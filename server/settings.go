package books

import (
	"database/sql"
	"errors"
	"fmt"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

type settings struct {
	// Book is the book the settings belong to, so a rule that reads them
	// (closeOverrideFor) reads that book's rows too.
	Book                 string
	CloseDate            string
	FiscalYearStartMonth int
	Currency             string
}

// settingsRecord is the settings row of a book (one per book, unique index
// idx_books_settings_book).
func settingsRecord(app core.App, bookID string) (*core.Record, error) {
	r, err := app.FindFirstRecordByData("books_settings", "book", bookID)
	if err != nil {
		return nil, fmt.Errorf("books: read the settings of book %s: %w", bookID, err)
	}
	return r, nil
}

func loadSettings(app core.App, bookID string) (settings, error) {
	r, err := settingsRecord(app, bookID)
	if err != nil {
		return settings{}, err
	}
	return settings{
		Book:                 bookID,
		CloseDate:            r.GetString("close_date"),
		FiscalYearStartMonth: r.GetInt("fiscal_year_start_month"),
		Currency:             r.GetString("currency"),
	}, nil
}

// stampCurrency gives a new money-bearing row the currency of its book and
// refuses any other. v0 keeps one currency per book; every row carries the
// column so multi-currency needs no migration. The book scope hook is bound
// first, so r's book is already filled.
func stampCurrency(app core.App, r *core.Record) error {
	s, err := loadSettings(app, r.GetString(bookField))
	if err != nil {
		return err
	}
	switch r.GetString("currency") {
	case "":
		r.Set("currency", s.Currency)
	case s.Currency:
	default:
		return refuse("Books uses one currency (%s). %s is not supported yet.", s.Currency, r.GetString("currency"))
	}
	return nil
}

// msgCurrencyFixed refuses a change of the books currency. Every amount in
// the books is in it, and no row is converted, so a change would show every
// existing amount under the wrong currency. The update rule pins the field
// for a person; this holds for Go and a superuser too.
const msgCurrencyFixed = "The currency of the books cannot change."

// Refusal texts of the costing settings (books design, "Inventory": an admin
// changes the method until the first inventory transaction posts; after that
// it is locked, with no method change and no revaluation).
const (
	msgCostingMethodLocked   = "The costing method cannot change after the first inventory transaction posts."
	msgCostingMethodRequired = "Choose a costing method: FIFO or average cost."
	msgCostingLockFixed      = "Books locks the costing method itself."
)

// checkCostingSettings guards costing_method and costing_locked. The method
// changes only while the lock is off, and never to none. The lock is the
// store's: lockCostingMethod sets it, under markCostingLock, when the first
// stock move is written, and nothing clears it, not even a write under the
// mark. The update rule does not pin the lock: this guard is the only barrier,
// and it holds for a person, Go and a superuser alike.
func checkCostingSettings(tx core.App, stored, r *core.Record) error {
	if r.GetBool("costing_locked") != stored.GetBool("costing_locked") {
		if stored.GetBool("costing_locked") || !hasTxMark(tx, markCostingLock, stored.Id) {
			return refuse(msgCostingLockFixed)
		}
	}
	method := r.GetString("costing_method")
	if method == stored.GetString("costing_method") {
		return nil
	}
	if stored.GetBool("costing_locked") {
		return refuseField("costing_method", msgCostingMethodLocked)
	}
	if method == "" {
		return refuseField("costing_method", msgCostingMethodRequired)
	}
	return nil
}

func registerSettingsGuard(app core.App) {
	// The close date is checked only when it changes, so an edit of another
	// setting is never refused over the close date.
	// Serialized with posting: an entry that posts after the pending
	// auto-reversal check would otherwise slip under the new close date.
	app.OnRecordUpdate("books_settings").BindFunc(func(e *core.RecordEvent) error {
		completing := false
		bookID := ""
		return serializedThen(e, func(tx core.App) error {
			// The stored row, not Original(): a caller that saved and changed
			// the record again without reloading carries a stale Original().
			stored, err := tx.FindRecordById("books_settings", e.Record.Id)
			if err != nil {
				return fmt.Errorf("read settings: %w", err)
			}
			if e.Record.GetString("currency") != stored.GetString("currency") {
				return refuse(msgCurrencyFixed)
			}
			if err := checkCostingSettings(tx, stored, e.Record); err != nil {
				return err
			}
			closeDate := e.Record.GetString("close_date")
			if closeDate != stored.GetString("close_date") {
				if err := checkCloseDate(tx, stored.GetString(bookField), closeDate); err != nil {
					return err
				}
			}
			// Checked only when it changes, as the close date: an account set
			// earlier that a direct write made inactive does not block an edit
			// of another setting.
			depositAccount := e.Record.GetString("sales_deposit_account")
			if depositAccount != stored.GetString("sales_deposit_account") {
				if err := checkSalesDepositSetting(tx, depositAccount); err != nil {
					return err
				}
			}
			completing = !stored.GetBool("setup_completed") && e.Record.GetBool("setup_completed")
			bookID = stored.GetString(bookField)
			return nil
		}, func(tx core.App) error {
			// A skipped starter chart, or one made by hand or imported, may
			// hold no retained-earnings account when setup completes. This
			// runs after the write, so the number follows the ownership that
			// the same write saves.
			if !completing {
				return nil
			}
			return ensureRetainedEarnings(tx, bookID)
		})
	})
	app.OnRecordDelete("books_settings").BindFunc(func(e *core.RecordEvent) error {
		// A book's delete removes its settings with it (book_lifecycle.go).
		if isBookDrop(e.App, e.Record) {
			return e.Next()
		}
		return refuse("Books settings cannot be deleted.")
	})
}

// msgSalesDepositSetting refuses a "Sales deposited to" account that a sale
// cannot be deposited to, keyed to sales_deposit_account.
const msgSalesDepositSetting = "Choose Ask or an active bank or Undeposited funds account"

// checkSalesDepositSetting validates a new "Sales deposited to": empty (Ask),
// or an account that exists and passes isDepositAccount. It runs before
// PocketBase's own relation check, so a missing account gets this text too.
func checkSalesDepositSetting(tx core.App, id string) error {
	if id == "" {
		return nil
	}
	account, err := tx.FindRecordById("books_accounts", id)
	if errors.Is(err, sql.ErrNoRows) {
		return refuseField("sales_deposit_account", msgSalesDepositSetting)
	}
	if err != nil {
		return fmt.Errorf("books: read the sales deposit account: %w", err)
	}
	if !isDepositAccount(account) {
		return refuseField("sales_deposit_account", msgSalesDepositSetting)
	}
	return nil
}

// checkCloseDate validates a new close date. Empty means no period is closed.
func checkCloseDate(app core.App, bookID, closeDate string) error {
	if closeDate == "" {
		return nil
	}
	if _, err := parseDay(closeDate); err != nil {
		return refuse("Close date: %v.", err)
	}
	return checkPendingAutoReversals(app, bookID, closeDate)
}
