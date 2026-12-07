package books

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"net/http"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/router"
	"github.com/pocketbase/dbx"

	"tinycld.org/core/audit"
	"tinycld.org/core/background"
	"tinycld.org/core/logging"
	"tinycld.org/core/readonly"
)

var log = logging.ForPackage("books")

// The sweep runs on PocketBase's cron, at the top of every hour. The reversal
// is dated auto_reverse_on, not the sweep time, so an hour's delay changes no
// balance. Core's read-only guard skips a cron tick during a pause.
const (
	autoReverseJobID    = "books_auto_reverse"
	autoReverseSchedule = "0 * * * *"
)

// pendingAutoReversals selects the posted entries whose auto-reverse date is
// on or before through and that no reversal has settled. A reversal that was
// posted settles the entry even after it is voided: re-reversing would undo
// the person's void. A draft reversal settles nothing. A voided or edited
// original is void, not posted, so it never matches. The subquery repeats
// the partial index's own condition (reverses is not empty), so SQLite uses
// idx_books_je_reverses for the lookup instead of scanning the table.
func pendingAutoReversals(app core.App, through string) *dbx.SelectQuery {
	return app.RecordQuery("books_journal_entries").
		AndWhere(dbx.NewExp(`[[books_journal_entries.status]] = 'posted'
			AND [[books_journal_entries.auto_reverse_on]] != ''
			AND [[books_journal_entries.auto_reverse_on]] <= {:through}
			AND NOT EXISTS (
				SELECT 1 FROM {{books_journal_entries}} [[r]]
				WHERE [[r.reverses]] != '' AND [[r.reverses]] = [[books_journal_entries.id]]
					AND [[r.status]] != 'draft'
			)`, dbx.Params{"through": through})).
		OrderBy("books_journal_entries.auto_reverse_on", "books_journal_entries.id")
}

// sweepableAutoReversals is pendingAutoReversals without the entries of an
// archived book: an archived book is read-only (Q39), so the sweep posts
// nothing in it. Its due reversals post on the first sweep after it is
// unarchived, dated their auto-reverse date. The close-date check still reads
// them (checkPendingAutoReversals), as they are still pending.
func sweepableAutoReversals(app core.App, through string) *dbx.SelectQuery {
	return pendingAutoReversals(app, through).
		AndWhere(dbx.NewExp(`NOT EXISTS (
			SELECT 1 FROM {{books_books}} [[b]]
			WHERE [[b.id]] = [[books_journal_entries.book]] AND [[b.archived]] = TRUE
		)`))
}

// runAutoReversals posts the reversal of every entry whose auto-reverse date
// has come, each in its own transaction, and returns how many it posted. A
// refused one (a closed period, a balance at the stored limit) is logged and
// left for a person; the sweep never forces it and goes on to the next.
//
// It must not run inside a transaction. PocketBase nests a transaction with
// no savepoint, so a refused reversal could not be undone on its own there,
// and logging it and going on would commit its partial writes.
//
// It stops between entries when ctx ends (the app's terminate) or read-only
// mode starts; the next sweep finds what is left.
func runAutoReversals(ctx context.Context, app core.App, now time.Time) (int, error) {
	if app.IsTransactional() {
		return 0, errors.New("the auto-reverse sweep must not run inside a transaction: each reversal commits on its own")
	}
	today := todayUTC(now)
	var due []*core.Record
	if err := sweepableAutoReversals(app, today).All(&due); err != nil {
		return 0, fmt.Errorf("find due auto-reversals: %w", err)
	}
	posted := 0
	for _, entry := range due {
		// A sweep writes without a request, so read-only mode cannot refuse
		// it; it stops instead.
		if ctx.Err() != nil || readonly.Active(app) {
			break
		}
		done, err := reverseIfPending(app, entry.Id, today)
		if err != nil {
			logAutoReverseFailure(entry, err)
			continue
		}
		if done {
			posted++
		}
	}
	return posted, nil
}

// reverseIfPending posts one auto-reversal in its own transaction. It reads
// the entry again inside the transaction, so an entry voided or reversed, or
// whose book was archived, since the sweep's query is left alone.
func reverseIfPending(app core.App, entryID, today string) (bool, error) {
	posted := false
	err := app.RunInTransaction(func(tx core.App) error {
		entry := &core.Record{}
		err := sweepableAutoReversals(tx, today).
			AndWhere(dbx.HashExp{"books_journal_entries.id": entryID}).
			Limit(1).One(entry)
		if errors.Is(err, sql.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		if err := autoReverse(tx, entry); err != nil {
			return err
		}
		posted = true
		return nil
	})
	return posted && err == nil, err
}

func logAutoReverseFailure(entry *core.Record, err error) {
	args := []any{"entry", entry.Id, "number", entry.GetString("number"), "err", err}
	var refusal *router.ApiError
	if errors.As(err, &refusal) && refusal.Status == http.StatusBadRequest {
		log.Warn("auto-reversal refused", args...)
		return
	}
	log.Error("auto-reversal failed", args...)
}

// autoReverse posts the reversal of entry dated its auto-reverse date. It
// goes through the same posting hook as a person's reversal: close date,
// stored limit, a new number, and inactive accounts allowed.
func autoReverse(tx core.App, entry *core.Record) error {
	rev, err := newReversalDraft(tx, entry, originAutoReversal, entry.GetString("auto_reverse_on"),
		"Automatic reversal of "+entry.GetString("number"), "")
	if err != nil {
		return err
	}
	if err := postDraft(tx, rev.Id, ""); err != nil {
		return err
	}
	return logAutoReversal(tx, entry, rev.Id)
}

// logAutoReversal writes the audit row of an automatic reversal. Core's audit
// hooks are request hooks, and the sweep makes no request, so without this the
// log holds no trace of an entry that nobody posted. The row is written
// through tx: it commits with the reversal, a failed write rolls the reversal
// back (the next sweep tries again), and a retried sweep writes no second row.
// The actor is the system (no request). The action is "created": audit_logs'
// action is a select, so a name of Books' own would need a core migration.
func logAutoReversal(tx core.App, original *core.Record, reversalID string) error {
	posted, err := tx.FindRecordById("books_journal_entries", reversalID)
	if err != nil {
		return fmt.Errorf("books: read the posted reversal: %w", err)
	}
	err = audit.Log(tx, "created", "books_journal_entries", posted.Id, entryLabel(posted), nil, map[string]any{
		"origin":          originAutoReversal,
		"reverses":        original.Id,
		"reverses_label":  entryLabel(original),
		"auto_reverse_on": original.GetString("auto_reverse_on"),
	})
	if err != nil {
		return fmt.Errorf("books: write the audit row of the automatic reversal: %w", err)
	}
	return nil
}

// checkPendingAutoReversals refuses a close date on or after an auto-reverse
// date that has not been reversed yet in the same book: the sweep could then
// never post it.
func checkPendingAutoReversals(app core.App, bookID, closeDate string) error {
	entry := &core.Record{}
	err := pendingAutoReversals(app, closeDate).
		AndWhere(dbx.HashExp{"books_journal_entries.book": bookID}).
		Limit(1).One(entry)
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	if err != nil {
		return fmt.Errorf("find pending auto-reversals: %w", err)
	}
	return refuse("%s reverses automatically on %s and has not been reversed yet. Reverse or void it before closing through %s.",
		entryName(entry), entry.GetString("auto_reverse_on"), closeDate)
}

// registerAutoReverseSweep puts the sweep on PocketBase's cron and also runs
// it when the server starts, so a reversal that fell due while the server was
// down does not wait for the next hour. Each run is a background job, so the
// app's terminate waits for it before the database closes.
func registerAutoReverseSweep(app core.App) {
	app.Cron().MustAdd(autoReverseJobID, autoReverseSchedule, func() { startAutoReverseSweep(app) })
	app.OnServe().BindFunc(func(e *core.ServeEvent) error {
		startAutoReverseSweep(app)
		return e.Next()
	})
}

func startAutoReverseSweep(app core.App) {
	background.For(app, "books").Run("books auto-reverse sweep", func(ctx context.Context) {
		n, err := runAutoReversals(ctx, app, time.Now())
		if err != nil {
			log.ErrorContext(ctx, "auto-reverse sweep failed", "err", err)
			return
		}
		if n > 0 {
			log.InfoContext(ctx, "auto-reversals posted", "count", n)
		}
	})
}
