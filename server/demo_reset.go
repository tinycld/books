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
// no record hook, and puts the two rows a new install has (the settings row
// and the document sequences) back to their new-install values.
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

// resetBook empties the book. A view needs nothing: it reads the tables.
func resetBook(txApp core.App) error {
	collections, err := txApp.FindAllCollections(core.CollectionTypeBase)
	if err != nil {
		return err
	}
	var names []any
	for _, c := range collections {
		// The book itself stays: the settings row and the sequences that the
		// reset keeps are filed under it, as on a new install.
		if !strings.HasPrefix(c.Name, "books_") || c.Name == "books_books" {
			continue
		}
		names = append(names, c.Name)
		if err := resetTable(txApp, c); err != nil {
			return fmt.Errorf("%s: %w", c.Name, err)
		}
	}
	// The books audit log is a view over core's audit rows of the books
	// tables. Without this it would list changes to rows that are gone.
	if _, err := txApp.DB().Delete("audit_logs", dbx.In("resource_type", names...)).Execute(); err != nil {
		return fmt.Errorf("audit_logs: %w", err)
	}
	return nil
}

func resetTable(txApp core.App, c *core.Collection) error {
	switch c.Name {
	case "books_settings":
		// Every book's row: the reset keeps the books, and each is new again.
		if _, err := txApp.DB().Update(c.Name, freshSettings, nil).Execute(); err != nil {
			return err
		}
		// The rows no longer name their logos, so nothing else would delete the files.
		return deleteFiles(txApp, c)
	case "books_doc_sequences":
		for _, seq := range freshSequences {
			params := dbx.Params{"prefix": seq.prefix, "next_number": seq.nextNumber}
			if _, err := txApp.DB().Update(c.Name, params, dbx.HashExp{"doc_type": seq.docType}).Execute(); err != nil {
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
