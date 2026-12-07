package books

import (
	"database/sql"
	"errors"
	"fmt"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/dbx"
)

// maxLinesPerEntry keeps an entry's lines inside one back-relation expand,
// which PocketBase caps at 1000 rows. It also keeps the sum of an entry's
// lines (at most 1000 x 10^15) inside Go's int while it is checked against
// maxStoredAmount.
const maxLinesPerEntry = 1000

// maxAmount is the largest line amount in minor units, ten trillion dollars.
// It is below maxStoredAmount, so one line alone always fits; the entry total
// and the balance rows are checked against maxStoredAmount separately.
const maxAmount = 1_000_000_000_000_000

// maxStoredAmount is the largest total Books stores: 2^53-1 minor units.
// PocketBase number fields are float64 in Go and JavaScript, and above 2^53-1
// a float64 drops integers, so a larger total would be saved wrong and drift
// from the ledger with no way for a rebuild to repair it.
const maxStoredAmount = 1<<53 - 1

// postEntry is the point of enforcement (spec, Ledger rules). It runs inside
// the entry update's transaction, before PocketBase writes the entry. Lines
// are validated before an edit voids its original, so a bad correction leaves
// the original untouched. Every error is returned, never handled here: a
// reversal or an edit posts inside the caller's transaction, which has no
// savepoint, so only a rollback of the whole transaction undoes its writes.
func postEntry(tx core.App, entry *core.Record, now time.Time) error {
	if err := checkOpeningEntry(tx, entry); err != nil {
		return err
	}
	day := entry.GetString("date")
	if _, err := parseDay(day); err != nil {
		return refuse("Date: %v.", err)
	}
	s, err := loadSettings(tx, entry.GetString(bookField))
	if err != nil {
		return err
	}
	if err := checkClosePeriod(tx, entry, s, day, now); err != nil {
		return err
	}
	if err := checkAutoReverseDate(entry, s); err != nil {
		return err
	}

	var reversed *core.Record
	if entry.GetString("reverses") != "" {
		target, err := reversalTarget(tx, entry)
		if err != nil {
			return err
		}
		if err := writeReversalLines(tx, entry, target); err != nil {
			return err
		}
		reversed = target
	}

	lines, err := entryLines(tx, entry.Id)
	if err != nil {
		return err
	}
	total, err := validateLines(tx, entry, lines, reversed != nil)
	if err != nil {
		return err
	}
	if err := checkSettles(tx, entry, lines); err != nil {
		return err
	}
	if err := checkOpeningLines(tx, entry, lines); err != nil {
		return err
	}
	// A transfer's reversal mirrors its lines, so the transfer rules apply to
	// the transfer itself only.
	if entry.GetString("doc_type") == docTypeTransfer && entry.GetString("reverses") == "" {
		if err := checkTransfer(tx, entry, lines); err != nil {
			return err
		}
	}
	// Inside the post's transaction: a refusal later in this post rolls the
	// new account back with it.
	touchesPL, err := touchesProfitAndLoss(tx, lines)
	if err != nil {
		return err
	}
	if touchesPL {
		if err := ensureRetainedEarnings(tx, entry.GetString(bookField)); err != nil {
			return err
		}
	}
	seq, number, err := numberFor(tx, entry, reversed, now)
	if err != nil {
		return err
	}
	return stampPosted(tx, entry, lines, day, seq, number, total, now)
}

// markPosting marks entryID while stampPosted stamps its lines, so the line
// guard lets the posted flag and the date through (checkLineStamp). The mark
// belongs to the posting transaction (txmarks.go) and to one entry: a write of
// another request, or a later write of the same transaction, reads none.
func markPosting(tx core.App, entryID string) func() {
	return setTxMark(tx, "entry.posting", entryID)
}

func isPosting(tx core.App, entryID string) bool {
	return hasTxMark(tx, "entry.posting", entryID)
}

// stampPosted freezes a validated entry: its lines carry the posting date,
// each line reaches its account's month row, and the entry takes its number.
// The lines of one account are added up first, so a month row is saved one
// time for each account, not one time for each line.
func stampPosted(tx core.App, entry *core.Record, lines []*core.Record, day string, seq int, number string, total int, now time.Time) error {
	defer markPosting(tx, entry.Id)()
	type sides struct{ debit, credit int }
	var accounts []string // in the order of their first line
	byAccount := map[string]*sides{}
	for _, line := range lines {
		line.Set("posted", true)
		line.Set("date", day)
		// The line took these at create; set again so a posted line always
		// holds its entry's, which checkDraftEdit keeps unchanged in the post.
		stampEntryCopies(line, entry)
		if err := tx.Save(line); err != nil {
			return fmt.Errorf("books: stamp line %s: %w", line.Id, err)
		}
		account := line.GetString("account")
		sum, seen := byAccount[account]
		if !seen {
			sum = &sides{}
			byAccount[account] = sum
			accounts = append(accounts, account)
		}
		sum.debit += line.GetInt("debit")
		sum.credit += line.GetInt("credit")
	}
	currency := entry.GetString("currency")
	for _, account := range accounts {
		sum := byAccount[account]
		if err := applyToBalances(tx, account, day, sum.debit, sum.credit, currency); err != nil {
			return err
		}
	}
	entry.Set("sequence", seq)
	entry.Set("number", number)
	entry.Set("total", total)
	entry.Set("posted_at", now)
	return nil
}

// touchesProfitAndLoss reports whether a line posts to an income or expense
// account, whose earlier years the Trial Balance folds onto retained earnings.
func touchesProfitAndLoss(tx core.App, lines []*core.Record) (bool, error) {
	for _, line := range lines {
		account, err := tx.FindRecordById("books_accounts", line.GetString("account"))
		if err != nil {
			return false, fmt.Errorf("books: read the account of a line: %w", err)
		}
		t, ok := accountType(account.GetString("type"))
		if !ok {
			return false, refuse("%s is not an account type.", account.GetString("type"))
		}
		if t.Group == "income" || t.Group == "expense" {
			return true, nil
		}
	}
	return false, nil
}

func entryLines(app core.App, entryID string) ([]*core.Record, error) {
	lines, err := app.FindRecordsByFilter("books_journal_lines", "entry = {:entry}", "position,id", 0, 0,
		dbx.Params{"entry": entryID})
	if err != nil {
		return nil, fmt.Errorf("books: read lines of %s: %w", entryID, err)
	}
	return lines, nil
}

// validateLines checks every line and returns the entry total. allowInactive
// is for reversals: a void must stay possible after an account is retired.
func validateLines(tx core.App, entry *core.Record, lines []*core.Record, allowInactive bool) (int, error) {
	if len(lines) < 2 {
		return 0, refuse("A journal entry needs at least two lines.")
	}
	if len(lines) > maxLinesPerEntry {
		return 0, refuse("A journal entry can have at most %d lines.", maxLinesPerEntry)
	}
	currency := entry.GetString("currency")
	debits, credits := 0, 0
	for i, line := range lines {
		n := i + 1
		d, c := line.GetInt("debit"), line.GetInt("credit")
		switch {
		case d < 0 || c < 0:
			return 0, refuse("Line %d: amounts cannot be negative.", n)
		case d > 0 && c > 0:
			return 0, refuse("Line %d has both a debit and a credit. Use one per line.", n)
		case d == 0 && c == 0:
			return 0, refuse("Line %d has no amount. Enter an amount or remove the line.", n)
		case d > maxAmount || c > maxAmount:
			return 0, refuse("Line %d: the amount is too large.", n)
		}
		account, err := tx.FindRecordById("books_accounts", line.GetString("account"))
		if errors.Is(err, sql.ErrNoRows) {
			return 0, refuse("Line %d: the account does not exist.", n)
		}
		if err != nil {
			return 0, fmt.Errorf("books: read the account of line %d: %w", n, err)
		}
		if account.GetBool("inactive") && !allowInactive {
			return 0, refuse("Line %d: account %s is inactive.", n, account.GetString("name"))
		}
		if account.GetString("currency") != currency || line.GetString("currency") != currency {
			return 0, refuse("Line %d: its currency does not match the entry (%s).", n, currency)
		}
		debits += d
		credits += c
	}
	if debits != credits {
		gap := debits - credits
		if gap < 0 {
			gap = -gap
		}
		return 0, refuse("Debits (%s) do not equal credits (%s). The entry is out of balance by %s.",
			formatMinor(debits), formatMinor(credits), formatMinor(gap))
	}
	if debits > maxStoredAmount {
		return 0, refuse("The entry total (%s) is more than the largest amount Books can store (%s).",
			formatMinor(debits), formatMinor(maxStoredAmount))
	}
	return debits, nil
}

// msgClosedThrough is the ledger's close-date refusal: the close date, then
// the refused day.
const msgClosedThrough = "The books are closed through %s. Ask a Books admin for a close-date override to post on %s."

// checkClosePeriod refuses a post on or before the close date unless the
// poster holds an unexpired override, which the entry then records. A post
// that needs no override records none, whatever the draft carried.
func checkClosePeriod(tx core.App, entry *core.Record, s settings, day string, now time.Time) error {
	overrideID, closed, err := closeOverrideFor(tx, s, entry.GetString("posted_by"), day, now)
	if err != nil {
		return err
	}
	if closed {
		return refuse(msgClosedThrough, s.CloseDate, day)
	}
	entry.Set("close_override", overrideID)
	return nil
}

// closeOverrideFor is the ledger's close-date rule for a write dated day by
// userID, the one rule of every Books write the close date governs (a post, a
// vendor credit application and its removal). A day after the close date, or
// a book with none, needs no override: "", false. A day on or before it needs
// the user's unexpired override in the settings' book: its id, or closed true
// when the user (or a write with no user) holds none there.
func closeOverrideFor(tx core.App, s settings, userID, day string, now time.Time) (overrideID string, closed bool, err error) {
	if s.CloseDate == "" || day > s.CloseDate {
		return "", false, nil
	}
	override, err := activeOverride(tx, userID, s.Book, now)
	if err != nil {
		return "", false, err
	}
	if override == nil {
		return "", true, nil
	}
	return override.Id, false, nil
}

// checkAutoReverseDate also keeps the date after the close date. The
// automatic reversal posts with no override, so one dated in the closed
// period could never post, and the close date could never move past it.
func checkAutoReverseDate(entry *core.Record, s settings) error {
	on := entry.GetString("auto_reverse_on")
	if on == "" {
		return nil
	}
	if entry.GetString("reverses") != "" {
		return refuse("A reversal cannot itself reverse automatically.")
	}
	if _, err := parseDay(on); err != nil {
		return refuse("Auto-reverse date: %v.", err)
	}
	if on <= entry.GetString("date") {
		return refuse("The auto-reverse date must be after the entry date.")
	}
	if s.CloseDate != "" && on <= s.CloseDate {
		return refuse("The books are closed through %s, so the auto-reverse date must be after it.", s.CloseDate)
	}
	return nil
}

// formatMinor renders minor units for a message: 123456 -> 1234.56.
func formatMinor(n int) string {
	sign := ""
	if n < 0 {
		sign, n = "-", -n
	}
	return fmt.Sprintf("%s%d.%02d", sign, n/100, n%100)
}
