package books

import (
	"database/sql"
	"errors"
	"fmt"
	"slices"
	"strings"
	"sync"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/dbx"
	validation "github.com/pocketbase/ozzo-validation/v4"
	"tinycld.org/core/offboard"
)

// Books' shipped reports are not published (published reports are hidden
// from guests, and Books bookkeepers are often guests), so a reader reaches
// them through a viewer share. Books keeps one direct viewer share on every
// `books.*` shipped report for each user whose books_access grants read, and
// removes it when that access goes or the user is offboarded. The report's
// owner (the first admin) needs none. An editor share someone gave by hand is
// never touched, and no viewer share is added beside it.
//
// These rows are written with app.Save, which skips core's share request
// guards (core/server/reports/shares.go): Books owns them.

const booksReportFilter = "shipped_key ~ 'books.%'"

func isBooksReport(r *core.Record) bool {
	return strings.HasPrefix(r.GetString("shipped_key"), "books.")
}

// booksReports lists every report a Books package ships. With a `%` in the
// value PocketBase's `~` is a plain LIKE, so the filter is a prefix match;
// LIKE ignores case, so isBooksReport checks the exact prefix.
func booksReports(app core.App) ([]*core.Record, error) {
	rows, err := app.FindRecordsByFilter("reports", booksReportFilter, "", 0, 0)
	if err != nil {
		return nil, fmt.Errorf("list Books reports: %w", err)
	}
	out := rows[:0]
	for _, r := range rows {
		if isBooksReport(r) {
			out = append(out, r)
		}
	}
	return out, nil
}

// canReadBooks reports whether userID may read the Books reports. An
// offboarded user keeps their role and Books grant (core anonymizes the
// record, it does not delete it), so books_access alone still says they can
// read; core's offboard contract removes their shares, so they count as
// unable to read. A user record that is gone can read nothing.
func canReadBooks(app core.App, userID string) (bool, error) {
	if userID == "" {
		return false, nil
	}
	user, err := app.FindRecordById("users", userID)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, fmt.Errorf("read user %s: %w", userID, err)
	}
	if offboard.IsOffboarded(user) {
		return false, nil
	}
	// A report share is not per book: the report's rules keep each reader in
	// the books they may read, so one readable book is enough for the share.
	level, err := highestLevel(app, userID)
	if err != nil {
		return false, err
	}
	return level.CanRead(), nil
}

// syncUserReportShares makes the user's direct viewer shares on the Books
// reports match their Books read access.
func syncUserReportShares(app core.App, userID string) error {
	canRead, err := canReadBooks(app, userID)
	if err != nil {
		return err
	}
	reports, err := booksReports(app)
	if err != nil {
		return err
	}
	for _, report := range reports {
		if canRead {
			err = addViewerShare(app, report, userID)
		} else {
			err = removeViewerShares(app, report, userID)
		}
		if err != nil {
			return err
		}
	}
	return nil
}

// shareBooksReport gives every user who can read Books a viewer share on
// report. books_access has one row for each book, so a reader of two books is
// checked once; addViewerShare also adds nothing to a share that exists.
func shareBooksReport(app core.App, report *core.Record) error {
	readers, err := app.FindRecordsByFilter("books_access", "can_read = true", "", 0, 0)
	if err != nil {
		return fmt.Errorf("list Books readers: %w", err)
	}
	seen := make(map[string]bool, len(readers))
	for _, r := range readers {
		userID := r.GetString("user")
		if seen[userID] {
			continue
		}
		seen[userID] = true
		canRead, err := canReadBooks(app, userID)
		if err != nil {
			return err
		}
		if !canRead {
			continue
		}
		if err := addViewerShare(app, report, userID); err != nil {
			return err
		}
	}
	return nil
}

// reconcileBooksReportShares syncs every user, so a share a failed hook
// missed (or one removed by hand) comes back.
func reconcileBooksReportShares(app core.App) error {
	users, err := app.FindAllRecords("users")
	if err != nil {
		return fmt.Errorf("list users: %w", err)
	}
	var errs []error
	for _, u := range users {
		if err := syncUserReportShares(app, u.Id); err != nil {
			errs = append(errs, fmt.Errorf("user %s: %w", u.Id, err))
		}
	}
	return errors.Join(errs...)
}

// addViewerShare saves a viewer share of report for userID unless the user
// owns it or already has a direct share of any role.
func addViewerShare(app core.App, report *core.Record, userID string) error {
	if userID == "" || report.GetString("owner") == userID {
		return nil
	}
	_, err := app.FindFirstRecordByFilter("report_shares", "report = {:r} && user = {:u} && group = ''",
		dbx.Params{"r": report.Id, "u": userID})
	if err == nil {
		return nil
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return fmt.Errorf("read the share of report %s for %s: %w", report.Id, userID, err)
	}
	col, err := app.FindCachedCollectionByNameOrId("report_shares")
	if err != nil {
		return fmt.Errorf("find report_shares: %w", err)
	}
	share := core.NewRecord(col)
	share.Set("report", report.Id)
	share.Set("user", userID)
	share.Set("role", "viewer")
	if err := app.Save(share); err != nil {
		// Two syncs can both find no share and both insert; core's unique
		// index refuses the second, and the share it wanted is there.
		if isNotUnique(err) {
			return nil
		}
		return fmt.Errorf("share report %s with %s: %w", report.Id, userID, err)
	}
	return nil
}

// isNotUnique reports whether err is only a unique index refusal, which
// PocketBase returns as validation errors coded validation_not_unique.
func isNotUnique(err error) bool {
	var errs validation.Errors
	if !errors.As(err, &errs) || len(errs) == 0 {
		return false
	}
	for _, fieldErr := range errs {
		var vErr validation.Error
		if !errors.As(fieldErr, &vErr) || vErr.Code() != "validation_not_unique" {
			return false
		}
	}
	return true
}

// removeViewerShares deletes the user's direct viewer shares on report;
// editor shares stay.
func removeViewerShares(app core.App, report *core.Record, userID string) error {
	if userID == "" || report.GetString("owner") == userID {
		return nil
	}
	rows, err := app.FindRecordsByFilter("report_shares",
		"report = {:r} && user = {:u} && group = '' && role = 'viewer'", "", 0, 0,
		dbx.Params{"r": report.Id, "u": userID})
	if err != nil {
		return fmt.Errorf("read the shares of report %s for %s: %w", report.Id, userID, err)
	}
	for _, row := range rows {
		if err := app.Delete(row); err != nil {
			return fmt.Errorf("remove the share of report %s for %s: %w", report.Id, userID, err)
		}
	}
	return nil
}

// registerReportShares keeps the shares in step. Books binds before core's
// reports.Register, so the serve handler calls e.Next() first: core's
// ReconcileShipped creates the shipped reports, then the reconcile runs. A
// failed sync is logged and never fails the write that caused it; the next
// serve start repairs it.
func registerReportShares(app core.App) {
	app.OnServe().BindFunc(func(e *core.ServeEvent) error {
		if err := e.Next(); err != nil {
			return err
		}
		if err := reconcileBooksReportShares(e.App); err != nil {
			log.Error("report shares not reconciled", "error", err)
		}
		return nil
	})
	app.OnRecordAfterCreateSuccess("reports").BindFunc(func(e *core.RecordEvent) error {
		if err := e.Next(); err != nil {
			return err
		}
		if !isBooksReport(e.Record) {
			return nil
		}
		if err := shareBooksReport(e.App, e.Record); err != nil {
			log.ErrorContext(e.Context, "report share sync failed", "report", e.Record.Id, "error", err)
		}
		return nil
	})
	syncUser := func(e *core.RecordEvent, userID string) {
		if err := syncUserReportShares(e.App, userID); err != nil {
			log.ErrorContext(e.Context, "report share sync failed", "user", userID, "error", err)
		}
	}
	onUser := func(e *core.RecordEvent) error {
		if err := e.Next(); err != nil {
			return err
		}
		syncUser(e, e.Record.Id)
		return nil
	}
	app.OnRecordAfterCreateSuccess("users").BindFunc(onUser)
	app.OnRecordAfterUpdateSuccess("users").BindFunc(onUser)
	// An update can move a row off Books or to another user, so the row as it
	// was is synced as well as the row as it is.
	onAccess := func(e *core.RecordEvent) error {
		if err := e.Next(); err != nil {
			return err
		}
		synced := map[string]bool{}
		for _, row := range []*core.Record{e.Record, e.Record.Original()} {
			user := row.GetString("user")
			if row.GetString("pkg") == "books" && !synced[user] {
				synced[user] = true
				syncUser(e, user)
			}
		}
		return nil
	}
	app.OnRecordAfterCreateSuccess("org_pkg_access").BindFunc(onAccess)
	app.OnRecordAfterUpdateSuccess("org_pkg_access").BindFunc(onAccess)
	app.OnRecordAfterDeleteSuccess("org_pkg_access").BindFunc(onAccess)

	reconcile := func(e *core.RecordEvent) {
		if err := reconcileBooksReportShares(e.App); err != nil {
			log.ErrorContext(e.Context, "report shares not reconciled", "record", e.Record.Id, "error", err)
		}
	}

	// A membership and the admin grant change one user's level in a book. The
	// after-success hooks run once the write commits, so the sync reads the
	// level the write gave.
	onGrant := func(e *core.RecordEvent) error {
		if err := e.Next(); err != nil {
			return err
		}
		syncUser(e, e.Record.GetString("user"))
		return nil
	}
	// An update can move a membership to another user, so the user the
	// stored row had is synced too. It is read from the stored row before the
	// write (storedBeforeUpdate), not from Original(): PocketBase does not
	// refresh Original() after a save, so an object saved twice (moved to a
	// user, then back) would name the wrong one.
	memberUsers := bindStoredBeforeUpdate(app, "books_book_members", func(stored *core.Record) string {
		return stored.GetString("user")
	})
	onGrantUpdate := func(e *core.RecordEvent) error {
		if err := e.Next(); err != nil {
			return err
		}
		synced := map[string]bool{e.Record.GetString("user"): true}
		syncUser(e, e.Record.GetString("user"))
		for _, user := range memberUsers.take(e.Record) {
			if !synced[user] {
				synced[user] = true
				syncUser(e, user)
			}
		}
		return nil
	}
	app.OnRecordAfterCreateSuccess("books_book_members").BindFunc(onGrant)
	app.OnRecordAfterUpdateSuccess("books_book_members").BindFunc(onGrantUpdate)
	app.OnRecordAfterDeleteSuccess("books_book_members").BindFunc(onGrant)
	app.OnRecordAfterCreateSuccess("books_admins").BindFunc(onGrant)
	app.OnRecordAfterDeleteSuccess("books_admins").BindFunc(onGrant)

	// A book's default level reaches every user with no membership of it, and
	// a new or deleted book adds or drops a level for each user, so these
	// writes sync every user.
	onBook := func(e *core.RecordEvent) error {
		if err := e.Next(); err != nil {
			return err
		}
		reconcile(e)
		return nil
	}
	app.OnRecordAfterCreateSuccess("books_books").BindFunc(onBook)
	app.OnRecordAfterDeleteSuccess("books_books").BindFunc(onBook)
	// An update reconciles when it changes what a book grants: its default
	// level or whether it is archived, compared with the stored row (as a
	// membership's user is, above).
	bookGrants := func(r *core.Record) string {
		return fmt.Sprintf("%s|%t", r.GetString("default_level"), r.GetBool("archived"))
	}
	storedGrants := bindStoredBeforeUpdate(app, "books_books", bookGrants)
	app.OnRecordAfterUpdateSuccess("books_books").BindFunc(func(e *core.RecordEvent) error {
		if err := e.Next(); err != nil {
			return err
		}
		now := bookGrants(e.Record)
		if slices.ContainsFunc(storedGrants.take(e.Record), func(stored string) bool { return stored != now }) {
			reconcile(e)
		}
		return nil
	})
}

// storedBeforeUpdate holds, for each record object an update saves, a value
// read from its stored row just before each save, until the update's
// after-success hook takes them. PocketBase does not refresh Original() after
// a save, so for an object saved twice it no longer holds the stored values;
// these do. One object saved twice in one transaction has both of its values
// held, and its first after-success hook takes them all.
type storedBeforeUpdate struct {
	mu     sync.Mutex
	values map[*core.Record][]string
}

// bindStoredBeforeUpdate binds the read of value from the stored row of each
// update of collection, before the write. A failed update drops what it held.
func bindStoredBeforeUpdate(app core.App, collection string, value func(stored *core.Record) string) *storedBeforeUpdate {
	s := &storedBeforeUpdate{values: map[*core.Record][]string{}}
	app.OnRecordUpdate(collection).BindFunc(func(e *core.RecordEvent) error {
		stored, err := e.App.FindRecordById(collection, e.Record.Id)
		if err != nil {
			return fmt.Errorf("books: read the stored %s row: %w", collection, err)
		}
		s.mu.Lock()
		s.values[e.Record] = append(s.values[e.Record], value(stored))
		s.mu.Unlock()
		return e.Next()
	})
	app.OnRecordAfterUpdateError(collection).BindFunc(func(e *core.RecordErrorEvent) error {
		s.take(e.Record)
		return e.Next()
	})
	return s
}

// take returns and forgets the values held for r.
func (s *storedBeforeUpdate) take(r *core.Record) []string {
	s.mu.Lock()
	defer s.mu.Unlock()
	values := s.values[r]
	delete(s.values, r)
	return values
}
