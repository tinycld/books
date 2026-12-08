package books

import (
	"fmt"
	"regexp"
	"slices"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/dbx"
)

var bookSlugPattern = regexp.MustCompile(`^[a-z0-9][a-z0-9-]{0,31}$`)

// The book's slug is the first part of every Books URL, so it may not be a
// name the Books routes already use.
var reservedBookSlugs = map[string]bool{
	"accounts": true, "banking": true, "bill-payments": true, "bills": true, "bins": true,
	"credit-memos": true, "customers": true, "dashboard": true, "deposits": true, "entries": true,
	"estimates": true, "expenses": true, "history": true, "index": true, "inventory-adjustments": true,
	"invoices": true, "lists": true, "opening-balances": true, "pay-bills": true, "payments": true,
	"products": true, "purchase-orders": true, "purchases": true, "reconcile": true, "refund-receipts": true,
	"reports": true, "sales": true, "sales-receipts": true, "settings": true, "setup": true,
	"statements": true, "taxes": true, "transfers": true, "vendor-credits": true, "vendor-refunds": true,
	"vendors": true, "write-offs": true,
	"new": true, "p": true, "public": true,
}

const (
	msgBookSlug          = "Choose another slug."
	msgBookSlugFixed     = "A book's slug cannot change."
	msgBookNotEmpty      = "Only an empty book can be deleted."
	msgLastBook          = "The last book cannot be deleted."
	msgCopySourceMissing = "The book to copy from does not exist."
)

// markBookDrop lets a book's delete remove the rows whose own guards refuse a
// delete (the settings row, the number sequences).
const markBookDrop = "books.bookDrop"

// bookStartRows are the per-book rows every book gets or a user keeps for
// themself: an otherwise empty book holds only these, and its delete removes
// them.
var bookStartRows = []string{
	"books_settings", "books_doc_sequences", "books_sidebar_shortcuts", "books_close_overrides",
}

// bookChart holds the book's chart of accounts. A delete of an empty book
// removes it after the start rows.
const bookChart = "books_accounts"

// registerBookLifecycle gives a new book its settings and number sequences
// (and copies from another book on request), keeps a book's slug, and lets
// only an empty book that is not the last one be deleted. Each runs in one
// transaction with the book's own write.
func registerBookLifecycle(app core.App) {
	app.OnRecordCreate("books_books").BindFunc(func(e *core.RecordEvent) error {
		if !hasLifecycle(e.Record.Collection()) {
			return e.Next()
		}
		slug := e.Record.GetString("slug")
		if !bookSlugPattern.MatchString(slug) || reservedBookSlugs[slug] {
			return refuseField("slug", msgBookSlug)
		}
		return serializedThen(e, func(tx core.App) error {
			return checkCopySource(tx, e.Record)
		}, func(tx core.App) error {
			return startBook(tx, e.Record)
		})
	})
	app.OnRecordUpdate("books_books").BindFunc(func(e *core.RecordEvent) error {
		if !hasLifecycle(e.Record.Collection()) {
			return e.Next()
		}
		stored, err := storedBookSlug(e.App, e.Record.Id)
		if err != nil {
			return err
		}
		if e.Record.GetString("slug") != stored {
			return refuseField("slug", msgBookSlugFixed)
		}
		return e.Next()
	})
	app.OnRecordDelete("books_books").BindFunc(func(e *core.RecordEvent) error {
		if !hasLifecycle(e.Record.Collection()) {
			return e.Next()
		}
		return serialized(e, func(tx core.App) error {
			if err := refuseNonEmptyBook(tx, e.Record.Id); err != nil {
				return err
			}
			return dropBookRows(tx, e.Record.Id)
		})
	})
}

// storedBookSlug is the slug the database holds for the book. The record's
// Original() cannot stand in for it: a record this process created keeps a
// blank original after its create, so every later save would look like a
// slug change.
func storedBookSlug(app core.App, id string) (string, error) {
	var slug string
	err := app.DB().NewQuery("SELECT slug FROM books_books WHERE id = {:id}").
		Bind(dbx.Params{"id": id}).Row(&slug)
	if err != nil {
		return "", fmt.Errorf("books: read the slug of book %s: %w", id, err)
	}
	return slug, nil
}

// hasLifecycle is false before 2100000061: a real boot binds the hooks before
// it migrates, and 2100000053 creates the first book before books_settings
// has a book field, from a slug that no rule here has checked.
func hasLifecycle(col *core.Collection) bool {
	return col.Fields.GetByName("copy_from") != nil
}

// checkCopySource refuses a copy_from that names no book. The create rule
// refuses it for a REST caller (the caller cannot read it); Go and a superuser
// skip the rule.
func checkCopySource(tx core.App, book *core.Record) error {
	from := book.GetString("copy_from")
	if from == "" {
		return nil
	}
	n, err := tx.CountRecords("books_books", dbx.HashExp{"id": from})
	if err != nil {
		return fmt.Errorf("books: read the book to copy from: %w", err)
	}
	if n == 0 {
		return refuseField("copy_from", msgCopySourceMissing)
	}
	return nil
}

// startBook writes the rows a new book needs: its settings (the source
// book's currency and fiscal year when it is a copy) and one number sequence
// per document type, then the copy.
func startBook(tx core.App, book *core.Record) error {
	from := book.GetString("copy_from")
	settingsCol, err := tx.FindCollectionByNameOrId("books_settings")
	if err != nil {
		return err
	}
	settings := core.NewRecord(settingsCol)
	for field, value := range freshSettings {
		settings.Set(field, value)
	}
	settings.Set(bookField, book.Id)
	if from != "" {
		source, err := settingsRecord(tx, from)
		if err != nil {
			return err
		}
		settings.Set("currency", source.GetString("currency"))
		settings.Set("fiscal_year_start_month", source.GetInt("fiscal_year_start_month"))
	}
	if err := tx.Save(settings); err != nil {
		return fmt.Errorf("books: save the new book's settings: %w", err)
	}

	seqCol, err := tx.FindCollectionByNameOrId("books_doc_sequences")
	if err != nil {
		return err
	}
	for _, seq := range freshSequences {
		r := core.NewRecord(seqCol)
		r.Set(bookField, book.Id)
		r.Set("doc_type", seq.docType)
		r.Set("prefix", seq.prefix)
		r.Set("next_number", seq.nextNumber)
		if err := tx.Save(r); err != nil {
			return fmt.Errorf("books: save the new book's %s sequence: %w", seq.docType, err)
		}
	}

	if from != "" {
		if err := copyBook(tx, from, book.Id, book.GetStringSlice("copy_kinds")); err != nil {
			return err
		}
	}
	// The fields only carry the request; a saved book names no source.
	if from == "" && len(book.GetStringSlice("copy_kinds")) == 0 {
		return nil
	}
	book.Set("copy_from", "")
	book.Set("copy_kinds", []string{})
	if err := tx.Save(book); err != nil {
		return fmt.Errorf("books: clear the new book's copy request: %w", err)
	}
	return nil
}

// refuseNonEmptyBook refuses the delete of the last book, and of a book that
// holds any row but the ones every book gets or a user keeps for themself and
// its chart of accounts. The chart does not count: setup always adds a
// retained-earnings account, and each row that can use an account is in a
// collection counted here, except the settings row, which goes with the book.
func refuseNonEmptyBook(tx core.App, bookID string) error {
	var books int
	if err := tx.DB().NewQuery("SELECT count(*) FROM books_books").Row(&books); err != nil {
		return fmt.Errorf("books: count the books: %w", err)
	}
	if books <= 1 {
		return refuse(msgLastBook)
	}
	for _, table := range bookScopedCollections {
		if slices.Contains(bookStartRows, table) || table == bookChart {
			continue
		}
		var hit int
		// table comes from the static bookScopedCollections list, never from input.
		err := tx.DB().NewQuery("SELECT count(*) FROM (SELECT 1 FROM " + table + " WHERE book = {:b} LIMIT 1)").
			Bind(dbx.Params{"b": bookID}).Row(&hit)
		if err != nil {
			return fmt.Errorf("books: read %s of the book: %w", table, err)
		}
		if hit > 0 {
			return refuse(msgBookNotEmpty)
		}
	}
	return nil
}

// dropBookRows deletes the book's start rows, then its chart, through the
// app, so the audit log and realtime see them go. The settings row goes
// first because it names the sales deposit account. Its members go by the
// relation's cascade.
func dropBookRows(tx core.App, bookID string) error {
	defer setTxMark(tx, markBookDrop, bookID)()
	for _, table := range bookStartRows {
		rows, err := tx.FindAllRecords(table, dbx.HashExp{bookField: bookID})
		if err != nil {
			return fmt.Errorf("books: read %s of the book: %w", table, err)
		}
		for _, r := range rows {
			if err := tx.Delete(r); err != nil {
				return fmt.Errorf("books: delete %s of the book: %w", table, err)
			}
		}
	}
	return dropBookChart(tx, bookID)
}

// dropBookChart deletes the book's accounts, each sub-account before its
// parent, so no delete clears the parent of an account that is still there.
func dropBookChart(tx core.App, bookID string) error {
	rows, err := tx.FindAllRecords(bookChart, dbx.HashExp{bookField: bookID})
	if err != nil {
		return fmt.Errorf("books: read the accounts of the book: %w", err)
	}
	parents := make(map[string]string, len(rows))
	for _, r := range rows {
		parents[r.Id] = r.GetString("parent")
	}
	depth := map[string]int{}
	for id := range parents {
		// The guard on account saves keeps the tree free of cycles; the
		// bound only keeps a bad row from looping here.
		for p := parents[id]; p != "" && depth[id] < len(parents); p = parents[p] {
			depth[id]++
		}
	}
	slices.SortStableFunc(rows, func(a, b *core.Record) int { return depth[b.Id] - depth[a.Id] })
	for _, r := range rows {
		if err := tx.Delete(r); err != nil {
			return fmt.Errorf("books: delete account %s of the book: %w", r.Id, err)
		}
	}
	return nil
}

// isBookDrop reports whether r is deleted by its book's delete.
func isBookDrop(app core.App, r *core.Record) bool {
	return hasTxMark(app, markBookDrop, r.GetString(bookField))
}
