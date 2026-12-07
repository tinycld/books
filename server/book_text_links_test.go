package books

import (
	"strings"
	"testing"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/dbx"
)

// bareUniqueColumns are the columns of a unique index that a bare row must
// fill, or the second bare row of the table collides with the first.
var bareUniqueColumns = map[string][]string{
	"books_invoices": {"public_token"},
	"books_accounts": {"name"},
	"books_products": {"code", "name_key"},
}

// bareRow inserts a row of table in book past every hook and rule, with only
// an id and a book: the scope hook reads nothing else of a link's target.
func bareRow(t *testing.T, app core.App, table, book string) string {
	t.Helper()
	id := newRecordID()
	values := dbx.Params{"id": id, bookField: book}
	for _, column := range bareUniqueColumns[table] {
		values[column] = newRecordID()
	}
	if _, err := app.DB().Insert(table, values).Execute(); err != nil {
		t.Fatalf("insert a row of %s: %v", table, err)
	}
	return id
}

// textLinkCase saves a row of book a whose text link names the id that
// target gives for a row of table; its other links name rows of a.
type textLinkCase struct {
	name, collection string
	fields           func(t *testing.T, app core.App, a string, target func(table string) string) map[string]any
}

// textLinkCases are the eight text links of bookTextLinks, one row each.
var textLinkCases = []textLinkCase{
	{"entry document", "books_journal_entries", func(t *testing.T, app core.App, a string, target func(string) string) map[string]any {
		return map[string]any{
			"book": a, "date": "2026-12-01", "status": "draft", "doc_type": "invoice", "origin": "document",
			"document": target("books_invoices"),
		}
	}},
	{"stock move document", stockMovesCollection, func(t *testing.T, app core.App, a string, target func(string) string) map[string]any {
		return stockMoveFields(t, app, a, 1, map[string]any{"document": target("books_invoices")})
	}},
	{"stock move line", stockMovesCollection, func(t *testing.T, app core.App, a string, target func(string) string) map[string]any {
		return stockMoveFields(t, app, a, 2, map[string]any{
			"document": bareRow(t, app, "books_invoices", a), "line": target("books_invoice_lines"),
		})
	}},
	{"stock move return_of", stockMovesCollection, func(t *testing.T, app core.App, a string, target func(string) string) map[string]any {
		return stockMoveFields(t, app, a, 3, map[string]any{
			"document": bareRow(t, app, "books_invoices", a), "return_of": target(stockMovesCollection),
		})
	}},
	{"inventory adjustment document", inventoryAdjustmentsCollection, func(t *testing.T, app core.App, a string, target func(string) string) map[string]any {
		return map[string]any{
			"book": a, "status": "draft", "kind": "recost", "date": "2026-12-01",
			"source": "books_invoices", "document": target("books_invoices"),
		}
	}},
	{"document send document", documentSendsCollection, func(t *testing.T, app core.App, a string, target func(string) string) map[string]any {
		return map[string]any{
			"book": a, "doc_type": "invoice", "document": target("books_invoices"), "to": "x@example.com",
			"customer": bareRow(t, app, "books_customers", a),
		}
	}},
	{"reconciliation line", reconciliationLinesCollection, func(t *testing.T, app core.App, a string, target func(string) string) map[string]any {
		return map[string]any{
			"book": a, "reconciliation": bareRow(t, app, reconciliationsCollection, a),
			"line": target("books_journal_lines"),
		}
	}},
	{"deposit item document", depositItemsCollection, func(t *testing.T, app core.App, a string, target func(string) string) map[string]any {
		return map[string]any{
			"book": a, "deposit": bareRow(t, app, depositsCollection, a),
			"line": bareRow(t, app, "books_journal_lines", a), "doc_type": "payment",
			"document": target(paymentsCollection),
		}
	}},
}

// stockMoveFields is a sale move of book a; seq keeps each saved move unique.
func stockMoveFields(t *testing.T, app core.App, a string, seq int, link map[string]any) map[string]any {
	t.Helper()
	account := bareRow(t, app, "books_accounts", a)
	fields := map[string]any{
		"book": a, "product": bareRow(t, app, "books_products", a), "date": "2026-12-01", "seq": seq,
		"kind": "sale", "source": "books_invoices", "asset_account": account, "offset_account": account,
	}
	for k, v := range link {
		fields[k] = v
	}
	return fields
}

func saveFields(app core.App, collection string, fields map[string]any) error {
	col, err := app.FindCollectionByNameOrId(collection)
	if err != nil {
		return err
	}
	r := core.NewRecord(col)
	r.Load(fields)
	return app.Save(r)
}

func TestBookScope_ATextLinkToAnotherBookIsRefused(t *testing.T) {
	app := newScopedApp(t)
	a := defaultBookID(t, app)
	b := mkBookWithSettings(t, app, "Second", "second", "none").Id
	for _, c := range textLinkCases {
		t.Run(c.name, func(t *testing.T) {
			fields := c.fields(t, app, a, func(table string) string { return bareRow(t, app, table, b) })
			err := saveFields(app, c.collection, fields)
			if err == nil || !strings.Contains(err.Error(), "different book") {
				t.Fatalf("err = %v, want the cross-book refusal", err)
			}
		})
	}
}

func TestBookScope_ATextLinkInItsOwnBookSaves(t *testing.T) {
	app := newScopedApp(t)
	a := defaultBookID(t, app)
	mkBookWithSettings(t, app, "Second", "second", "none")
	for _, c := range textLinkCases {
		t.Run(c.name, func(t *testing.T) {
			fields := c.fields(t, app, a, func(table string) string { return bareRow(t, app, table, a) })
			if err := saveFields(app, c.collection, fields); err != nil {
				t.Fatalf("a row of book A that names a row of book A: %v", err)
			}
		})
	}
}

// A text link that names no row reaches no book, so the scope hook passes it:
// whether the id must exist is the other guards' check, and a missing row is
// in no other book.
func TestBookScope_ADanglingTextLinkIsNotCrossBook(t *testing.T) {
	app := newScopedApp(t)
	a := defaultBookID(t, app)
	mkBookWithSettings(t, app, "Second", "second", "none")
	for _, c := range textLinkCases {
		t.Run(c.name, func(t *testing.T) {
			fields := c.fields(t, app, a, func(string) string { return newRecordID() })
			if err := saveFields(app, c.collection, fields); err != nil {
				t.Fatalf("a row of book A with a dangling text link: %v", err)
			}
		})
	}
}

func TestBookScope_ATextLinkChangedToAnotherBookIsRefused(t *testing.T) {
	app := newScopedApp(t)
	a := defaultBookID(t, app)
	b := mkBookWithSettings(t, app, "Second", "second", "none").Id
	entry := saveRecord(t, app, "books_journal_entries", map[string]any{
		"book": a, "date": "2026-12-01", "status": "draft", "doc_type": "invoice", "origin": "document",
		"document": bareRow(t, app, "books_invoices", a),
	})
	entry.Set("document", bareRow(t, app, "books_invoices", b))
	if err := app.Save(entry); err == nil || !strings.Contains(err.Error(), "different book") {
		t.Fatalf("err = %v, want the cross-book refusal", err)
	}
	// The same id, read as another kind of document, names a row of book B.
	entry = reload(t, app, "books_journal_entries", entry.Id)
	if _, err := app.DB().Insert(paymentsCollection, dbx.Params{"id": entry.GetString("document"), bookField: b}).Execute(); err != nil {
		t.Fatal(err)
	}
	entry.Set("doc_type", "payment")
	if err := app.Save(entry); err == nil || !strings.Contains(err.Error(), "different book") {
		t.Fatalf("doc type change: err = %v, want the cross-book refusal", err)
	}
}

// A new document doc type that posts an entry needs its collection here, or
// its entries' document link goes unchecked.
func TestBookScope_EveryDocumentDocTypeHasATextLinkTarget(t *testing.T) {
	for docType := range documentDocTypes {
		collection, ok := entryDocumentCollections[docType]
		if !ok || !isBookScoped(collection) {
			t.Errorf("doc type %q: target %q, want a book-scoped collection", docType, collection)
		}
	}
}

// withTextLink adds a text link on books_customers.code for one test.
func withTextLink(t *testing.T, target func(r *core.Record) string) {
	t.Helper()
	before := bookTextLinks["books_customers"]
	bookTextLinks["books_customers"] = append(slicesClone(before), textLink{field: "code", target: target})
	t.Cleanup(func() { bookTextLinks["books_customers"] = before })
}

func slicesClone(links []textLink) []textLink { return append([]textLink(nil), links...) }

// Only a name of the static list reaches the SQL text: a target outside it is
// an error, and no table is read.
func TestBookScope_ATextLinkTargetOutsideTheListIsAnError(t *testing.T) {
	app := newScopedApp(t)
	a := defaultBookID(t, app)
	mkBookWithSettings(t, app, "Second", "second", "none")
	withTextLink(t, func(*core.Record) string { return "users; DROP TABLE books_books" })
	err := saveFields(app, "books_customers", map[string]any{"book": a, "display_name": "One", "code": "ONE"})
	if err == nil || !strings.Contains(err.Error(), "not a book-scoped collection") {
		t.Fatalf("err = %v, want the unknown-target error", err)
	}
	var n int
	if err := app.DB().NewQuery("SELECT count(*) FROM books_books").Row(&n); err != nil || n != 2 {
		t.Fatalf("books = %d (%v), want 2", n, err)
	}
}

// With one book no text link is read: this target would be an error if it
// were.
func TestBookScope_OneBookReadsNoTextLink(t *testing.T) {
	app := newScopedApp(t)
	withTextLink(t, func(*core.Record) string { return "users" })
	saveRecord(t, app, "books_customers", map[string]any{"display_name": "One", "code": "ONE"})
}
