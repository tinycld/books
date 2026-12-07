package books

import (
	"fmt"
	"strings"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/dbx"

	"tinycld.org/core/changesignal"
	"tinycld.org/core/demoreset"
)

// The nightly demo reset seeds the book again, and the seed expects an empty
// book: its accounts have unique numbers, and its documents take the first
// numbers of each sequence. The reset script cannot empty the book through
// the API: the rows have no owner, and posted entries refuse a delete. So
// books registers a Reset that empties every books table in SQL, which runs
// no record hook, then deletes every book but the oldest and puts the oldest
// book's two kinds of rows a new install has (the settings row and the
// document sequences) back to their new-install values. Every write the hooks
// let through is a record write (the books, the sequences, the audit rows);
// only the emptying of the tables and the settings row stay in SQL
// (resetTable says why).
//
// Runs only on a demo deployment (demoreset).
func registerDemoReset() {
	demoreset.Register("books", resetBook)
}

// freshSettings is the books_settings row of a new install (migrations
// 2100000001, 2100000011, 2100000038, 2100000060). demo_reset_test.go compares it with a
// newly migrated database, so a migration that adds a field fails the test
// until the field is added here.
var freshSettings = dbx.Params{
	"close_date":               "",
	"fiscal_year_start_month":  1,
	"currency":                 "USD",
	"business_name":            "",
	"tax_id":                   "",
	"address":                  "",
	"phone":                    "",
	"email":                    "",
	"website":                  "",
	"ownership":                "",
	"setup_started":            false,
	"setup_completed":          false,
	"threshold_1099":           200000,
	"default_customer_message": "",
	"purchase_lines":           "both",
	"sales_deposit_account":    "",
	"costing_method":           "fifo",
	"costing_locked":           false,
	"logo":                     "",
	"logo_size":                0,
}

// freshBook is the books_books row of a new install (migrations 2100000053,
// 2100000061), its id and slug aside: the reset keeps the book's id, and its
// slug is fixed, the first part of every Books URL. The name is the one 2100000053
// gives a book whose business has no name, as the reset leaves it.
var freshBook = dbx.Params{
	"name":          "Books",
	"default_level": "bookkeeper",
	"archived":      false,
	"sort":          0,
	"copy_from":     "",
	"copy_kinds":    "[]",
}

type freshSequence struct {
	docType    string
	prefix     string
	nextNumber int
}

// freshSequences are the books_doc_sequences rows of a new install, one per
// document type. Checked against a newly migrated database as freshSettings is.
var freshSequences = []freshSequence{
	{"journal", "", 1},
	{"transfer", "TR-", 1},
	{"invoice", "", 1001},
	{"sales_receipt", "", 1001},
	{"estimate", "", 1001},
	{"bill", "", 1001},
	{"expense", "", 1001},
	{"payment", "", 1001},
	{"bill_payment", "", 1001},
	{"credit_memo", "", 1001},
	{"vendor_credit", "", 1001},
	{"vendor_refund", "", 1001},
	{"refund_receipt", "", 1001},
	{"write_off", "", 1001},
	{"deposit", "", 1001},
	{"inventory_adjustment", "IA-", 1},
	{"statement", "ST-", 1001},
	{"purchase_order", "", 1001},
}

// resetBook returns Books to a new install, which has one book: it keeps the
// oldest book, with its id, empties it, and deletes every other book. The
// tables are emptied first, so the book-delete hook, which refuses a book
// with rows, lets each other book go by a record delete. The kept book and
// its sequences return to their new-install values by record saves, after
// the entries whose numbers the sequence guard reads are gone. A view needs
// nothing: it reads the tables.
func resetBook(txApp core.App) error {
	return resetBookSyncing(txApp, reconcileBooksReportShares)
}

// resetBookSyncing is resetBook with its share sync passed in, so a test can
// fail the sync without changing anything another test reads.
func resetBookSyncing(txApp core.App, syncShares func(core.App) error) error {
	keep, err := oldestBook(txApp)
	if err != nil {
		return err
	}
	collections, err := txApp.FindAllCollections(core.CollectionTypeBase)
	if err != nil {
		return err
	}
	names := []any{"books_books"}
	for _, c := range collections {
		if !strings.HasPrefix(c.Name, "books_") || c.Name == "books_books" {
			continue
		}
		names = append(names, c.Name)
		if err := resetTable(txApp, c, keep); err != nil {
			return fmt.Errorf("%s: %w", c.Name, err)
		}
	}
	if err := resetSequences(txApp, keep); err != nil {
		return fmt.Errorf("books_doc_sequences: %w", err)
	}
	if err := resetBooks(txApp, keep); err != nil {
		return fmt.Errorf("books_books: %w", err)
	}
	// The books audit log is a view over core's audit rows of the books
	// tables. Without this it would list changes to rows that are gone.
	audits, err := txApp.FindAllRecords("audit_logs", dbx.In("resource_type", names...))
	if err != nil {
		return fmt.Errorf("audit_logs: %w", err)
	}
	for _, a := range audits {
		if err := txApp.Delete(a); err != nil {
			return fmt.Errorf("audit_logs: %w", err)
		}
	}
	// The SQL of resetTable removed every membership with no record hook, so
	// no share sync ran for it. A failed sync fails the reset, which then
	// rolls back whole: a reset that left the shares of the old books would
	// show reports to people who no longer read them.
	if err := syncShares(txApp); err != nil {
		return fmt.Errorf("sync the report shares: %w", err)
	}
	return nil
}

// resetBooks deletes every book but keep and puts keep back to its
// new-install values (its id and slug kept), each by a record write.
func resetBooks(txApp core.App, keep string) error {
	others, err := txApp.FindAllRecords("books_books", dbx.Not(dbx.HashExp{"id": keep}))
	if err != nil {
		return err
	}
	for _, b := range others {
		if err := txApp.Delete(b); err != nil {
			return err
		}
	}
	book, err := txApp.FindRecordById("books_books", keep)
	if err != nil {
		return err
	}
	for field, value := range freshBook {
		book.Set(field, value)
	}
	return txApp.Save(book)
}

// resetSequences puts the kept book's sequences back to their new-install
// values, each by a record save. It runs after the tables are emptied: the
// sequence guard refuses a next number at or below a number in use.
func resetSequences(txApp core.App, keep string) error {
	for _, seq := range freshSequences {
		r, err := txApp.FindFirstRecordByFilter("books_doc_sequences", "book = {:book} && doc_type = {:type}",
			dbx.Params{"book": keep, "type": seq.docType})
		if err != nil {
			return fmt.Errorf("read the %s sequence: %w", seq.docType, err)
		}
		r.Set("prefix", seq.prefix)
		r.Set("next_number", seq.nextNumber)
		if err := txApp.Save(r); err != nil {
			return fmt.Errorf("reset the %s sequence: %w", seq.docType, err)
		}
	}
	return nil
}

// resetTable empties c, except the two tables a new book has rows in: of
// those the other books' rows are deleted, the kept book's settings return
// to their new-install values, and its sequences are left to resetSequences.
//
// The demo reset is a superuser job, which CONTRIBUTING.md lets write in raw
// SQL. The emptying is SQL, past every hook, by design: the immutability
// guards refuse the delete of a posted row for good, and the reset must
// remove every row. A delete has no field checks to skip. The settings row is
// SQL too: its guards hold the currency and the costing lock fixed for good,
// and the reset puts back the new-install values they refuse. The values are
// the static ones of freshSettings, which demo_reset_test.go compares with a
// newly migrated database. No record hook sees these writes, so each table
// is signalled (changesignal.Touch) for the live screens that read it.
func resetTable(txApp core.App, c *core.Collection, keep string) error {
	// Touch waits for the commit, so a reset that rolls back signals nothing.
	changesignal.Touch(txApp, c.Name)
	switch c.Name {
	case "books_settings", "books_doc_sequences":
		if _, err := txApp.DB().Delete(c.Name, dbx.Not(dbx.HashExp{"book": keep})).Execute(); err != nil {
			return err
		}
	}
	switch c.Name {
	case "books_settings":
		if _, err := txApp.DB().Update(c.Name, freshSettings, dbx.HashExp{"book": keep}).Execute(); err != nil {
			return err
		}
		// No row names a logo now, so nothing else would delete the files.
		return deleteFiles(txApp, c)
	case "books_doc_sequences":
		return nil
	}
	if _, err := txApp.DB().Delete(c.Name, nil).Execute(); err != nil {
		return err
	}
	return deleteFiles(txApp, c)
}

// deleteFiles removes the stored files of a collection with a file field. The
// rows are gone, so nothing else would ever delete them.
func deleteFiles(txApp core.App, c *core.Collection) error {
	if !hasFileField(c) {
		return nil
	}
	fsys, err := txApp.NewFilesystem()
	if err != nil {
		return err
	}
	defer fsys.Close()
	if errs := fsys.DeletePrefix(c.BaseFilesPath()); len(errs) > 0 {
		return errs[0]
	}
	return nil
}

func hasFileField(c *core.Collection) bool {
	for _, f := range c.Fields {
		if f.Type() == core.FieldTypeFile {
			return true
		}
	}
	return false
}
