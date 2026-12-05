package books

import (
	"database/sql"
	"errors"
	"fmt"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/dbx"
)

// The refusals of a line that settles another line (a payment line that pays
// an invoice line). They live here, not in lines.go or posting.go, because the
// client's entry-message test reads those two files.
const (
	msgSettlesEntryKind  = "Only a line of a journal entry can settle another line."
	msgSettlesAccount    = "Line %d: only a line on Accounts receivable or Accounts payable can settle another line."
	msgSettlesNoParty    = "Line %d: a line that settles another line needs a customer on Accounts receivable, or a vendor on Accounts payable."
	msgSettlesMissing    = "Line %d: the line it settles does not exist."
	msgSettlesOwnEntry   = "Line %d: a line cannot settle a line of its own entry."
	msgSettlesNotPosted  = "Line %d: the line it settles is not in a posted entry."
	msgSettlesTargetKind = "Line %d: the line it settles must be a line of a journal entry that settles no other line."
	msgSettlesParty      = "Line %d: it must be on the same kind of account and name the same customer or vendor as the line it settles."
	msgSettlesSide       = "Line %d: a debit settles a credit, and a credit settles a debit."
)

const (
	msgSettlesOver = "Line %d: the lines of this entry settle %s of entry %s, and only %s is open."
	msgVoidSettled = "%s has a line that entry %s settles. Void entry %s first."
)

// settledByQuery selects the number of the first posted entry with a line
// that settles a line of {:entry}. It repeats the partial index's own
// condition (settles is not empty), because SQLite uses a partial index only when
// the query's WHERE implies it. SQLite picks one of two plans. With statistics
// that show few or no settled lines, it scans the partial index (it holds only
// settled lines), then reads t by its id. With many settled lines, it reads t
// by idx_books_jlines_entry, then searches the settles index. With stale
// statistics ("0 0" written before a book imported its settled history; PRAGMA
// optimize re-analyzes a table only after a large change in its row count),
// each void scans the settled lines only, never the whole lines table.
const settledByQuery = `SELECT se.number FROM books_journal_lines t
JOIN books_journal_lines s ON s.settles = t.id
JOIN books_journal_entries se ON se.id = s.entry
WHERE t.entry = {:entry} AND s.settles != '' AND se.status = 'posted'
ORDER BY se.sequence LIMIT 1`

// The open amount of one item: the net of its stored rows. A settling line
// and the reversal of a settling line are rows of the item they settle.
const (
	receivableItemNetQuery = `SELECT COALESCE(SUM(debit - credit), 0) FROM books_receivable_items WHERE item = {:item}`
	payableItemNetQuery    = `SELECT COALESCE(SUM(debit - credit), 0) FROM books_payable_items WHERE item = {:item}`
)

// checkSettles holds the post-time rules of the `settles` field. It runs at
// post only: the drafts of one import group are created before any is posted,
// so at create time the target can still be a draft.
func checkSettles(tx core.App, entry *core.Record, lines []*core.Record) error {
	settlers := false
	for _, line := range lines {
		if line.GetString("settles") != "" {
			settlers = true
			break
		}
	}
	if !settlers {
		return nil
	}
	if !isPlainJournal(entry) {
		return refuse(msgSettlesEntryKind)
	}
	var bounds []*settleBound
	byTarget := map[string]*settleBound{}
	for i, line := range lines {
		if line.GetString("settles") == "" {
			continue
		}
		target, err := checkSettlingLine(tx, entry, line, i+1)
		if err != nil {
			return err
		}
		b := byTarget[target.Id]
		if b == nil {
			b = &settleBound{target: target, line: i + 1}
			byTarget[target.Id] = b
			bounds = append(bounds, b)
		}
		b.sum += settledAmount(line, target)
	}
	for _, b := range bounds {
		if err := checkSettleBound(tx, b); err != nil {
			return err
		}
	}
	return nil
}

// settleBound is what the lines of one posting entry settle of one target
// line: the sum, and the number of the first line that settles it.
type settleBound struct {
	target *core.Record
	line   int
	sum    int
}

// settledAmount is the side of line that settles target: its credit for a
// debit target, its debit for a credit target.
func settledAmount(line, target *core.Record) int {
	if target.GetInt("debit") > 0 {
		return line.GetInt("credit")
	}
	return line.GetInt("debit")
}

// checkSettleBound refuses the lines of an entry that settle more of a target
// than is open. The stored rows hold the state before this post: an entry's
// own rows are refreshed after its update.
func checkSettleBound(tx core.App, b *settleBound) error {
	account, err := tx.FindRecordById("books_accounts", b.target.GetString("account"))
	if err != nil {
		return fmt.Errorf("books: read the account of a settled line: %w", err)
	}
	open, err := settledOpenAmount(tx, b.target, account)
	if err != nil {
		return err
	}
	if b.sum <= open {
		return nil
	}
	targetEntry, err := tx.FindRecordById("books_journal_entries", b.target.GetString("entry"))
	if err != nil {
		return fmt.Errorf("books: read the entry of a settled line: %w", err)
	}
	return refuse(msgSettlesOver, b.line, formatMinor(b.sum), targetEntry.GetString("number"), formatMinor(open))
}

// settledOpenAmount is the open amount of the item of line target on the
// target's own side, in cents, 0 or more. account is the target's account; its
// type picks the table.
func settledOpenAmount(tx core.App, target, account *core.Record) (int, error) {
	query := receivableItemNetQuery
	if account.GetString("type") == "accounts_payable" {
		query = payableItemNetQuery
	}
	var net int
	if err := tx.DB().NewQuery(query).Bind(dbx.Params{"item": target.Id}).Row(&net); err != nil {
		return 0, fmt.Errorf("books: read the open amount of line %s: %w", target.Id, err)
	}
	open := net
	if target.GetInt("debit") == 0 {
		open = -net
	}
	return max(open, 0), nil
}

// refuseVoidOfSettled refuses the void of an entry while a posted entry has a
// line that settles one of its lines.
func refuseVoidOfSettled(tx core.App, entry *core.Record) error {
	var number string
	err := tx.DB().NewQuery(settledByQuery).Bind(dbx.Params{"entry": entry.Id}).Row(&number)
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	if err != nil {
		return fmt.Errorf("books: read the entries that settle a line of %s: %w", entry.Id, err)
	}
	return refuse(msgVoidSettled, entryName(entry), number, number)
}

// isPlainJournal is true for a journal entry that is not a reversal.
func isPlainJournal(entry *core.Record) bool {
	return entry.GetString("doc_type") == docTypeJournal && entry.GetString("reverses") == ""
}

// partyField is the line field that names the party of a receivable or payable
// account type, or "" for any other type.
func partyField(accountType string) string {
	switch accountType {
	case "accounts_receivable":
		return "customer"
	case "accounts_payable":
		return "vendor"
	}
	return ""
}

func accountTypeOfLine(tx core.App, line *core.Record) (string, error) {
	account, err := tx.FindRecordById("books_accounts", line.GetString("account"))
	if err != nil {
		return "", fmt.Errorf("books: read the account of a line that settles: %w", err)
	}
	return account.GetString("type"), nil
}

// checkSettlingLine checks line n, which settles another line, and returns
// the line it settles.
func checkSettlingLine(tx core.App, entry, line *core.Record, n int) (*core.Record, error) {
	kind, err := accountTypeOfLine(tx, line)
	if err != nil {
		return nil, err
	}
	party := partyField(kind)
	if party == "" {
		return nil, refuse(msgSettlesAccount, n)
	}
	if line.GetString(party) == "" {
		return nil, refuse(msgSettlesNoParty, n)
	}
	target, err := tx.FindRecordById("books_journal_lines", line.GetString("settles"))
	if errors.Is(err, sql.ErrNoRows) {
		return nil, refuse(msgSettlesMissing, n)
	}
	if err != nil {
		return nil, fmt.Errorf("books: read the line that line %d settles: %w", n, err)
	}
	if target.GetString("entry") == entry.Id {
		return nil, refuse(msgSettlesOwnEntry, n)
	}
	targetEntry, err := tx.FindRecordById("books_journal_entries", target.GetString("entry"))
	if err != nil {
		return nil, fmt.Errorf("books: read the entry of the line that line %d settles: %w", n, err)
	}
	if !target.GetBool("posted") || targetEntry.GetString("status") != statusPosted {
		return nil, refuse(msgSettlesNotPosted, n)
	}
	if !isPlainJournal(targetEntry) || target.GetString("settles") != "" {
		return nil, refuse(msgSettlesTargetKind, n)
	}
	targetKind, err := accountTypeOfLine(tx, target)
	if err != nil {
		return nil, err
	}
	if targetKind != kind || target.GetString(party) != line.GetString(party) {
		return nil, refuse(msgSettlesParty, n)
	}
	if (line.GetInt("debit") > 0) == (target.GetInt("debit") > 0) {
		return nil, refuse(msgSettlesSide, n)
	}
	return target, nil
}
