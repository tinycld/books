package books

import (
	"fmt"
	"strings"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/dbx"

	"tinycld.org/core/demoreset"
)

// The nightly demo reset seeds the book again, and the seed expects an empty
// book: its accounts have unique numbers, and its documents take the first
// numbers of each sequence. The reset script cannot empty the book through
// the API: the rows have no owner, and posted entries refuse a delete. So
// books registers a Reset that empties every books table in SQL, which runs
// no record hook, deletes every book but the oldest, and puts the oldest
// book's two kinds of rows a new install has (the settings row and the
// document sequences) back to their new-install values.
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
// book-delete hooks refuse a book with rows and the last book, so the other
// books go by SQL too, after their rows. A view needs nothing: it reads the
// tables.
func resetBook(txApp core.App) error {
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
	if err := trackRawBookWrite(txApp); err != nil {
		return err
	}
	if _, err := txApp.DB().Delete("books_books", dbx.Not(dbx.HashExp{"id": keep})).Execute(); err != nil {
		return fmt.Errorf("books_books: %w", err)
	}
	if _, err := txApp.DB().Update("books_books", freshBook, dbx.HashExp{"id": keep}).Execute(); err != nil {
		return fmt.Errorf("books_books: %w", err)
	}
	// The books audit log is a view over core's audit rows of the books
	// tables. Without this it would list changes to rows that are gone.
	if _, err := txApp.DB().Delete("audit_logs", dbx.In("resource_type", names...)).Execute(); err != nil {
		return fmt.Errorf("audit_logs: %w", err)
	}
	// The SQL above changed every user's levels (books, memberships, the
	// default level) with no record hook, so no share sync ran. A sync that
	// fails is logged, as the hooks' syncs are: the next serve start
	// reconciles again, and the reset itself is done.
	if err := reconcileBooksReportShares(txApp); err != nil {
		log.Error("report shares not reconciled after the demo reset", "error", err)
	}
	return nil
}

// resetTable empties c, except the two tables a new book has rows in: of
// those the kept book's rows return to their new-install values and the other
// books' rows are deleted.
func resetTable(txApp core.App, c *core.Collection, keep string) error {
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
		for _, seq := range freshSequences {
			params := dbx.Params{"prefix": seq.prefix, "next_number": seq.nextNumber}
			where := dbx.HashExp{"book": keep, "doc_type": seq.docType}
			if _, err := txApp.DB().Update(c.Name, params, where).Execute(); err != nil {
				return err
			}
		}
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
