package books

import (
	"strings"
	"testing"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

func newScopedApp(t *testing.T) core.App {
	t.Helper()
	app := newBooksApp(t)
	registerBookScope(app)
	return app
}

func scopeAccount(t *testing.T, app core.App, book string) *core.Record {
	t.Helper()
	return saveRecord(t, app, "books_accounts", map[string]any{
		"book": book, "name": "Cash", "type": "bank", "detail_type": "checking",
	})
}

func scopeEntry(t *testing.T, app core.App, book string) *core.Record {
	t.Helper()
	return saveRecord(t, app, "books_journal_entries", map[string]any{
		"book": book, "date": "2026-12-01", "status": "draft", "doc_type": "journal", "origin": "manual",
	})
}

func TestBookScope_TopLevelRowGoesToTheSoleBook(t *testing.T) {
	app := newScopedApp(t)
	c := saveRecord(t, app, "books_customers", map[string]any{"display_name": "One", "code": "ONE"})
	if c.GetString("book") != defaultBookID(t, app) {
		t.Fatalf("book = %q, want the default book", c.GetString("book"))
	}
}

func TestBookScope_TopLevelRowNeedsABookWhenThereAreTwo(t *testing.T) {
	app := newScopedApp(t)
	mkBook(t, app, "Second", "second", "none")
	col, _ := app.FindCollectionByNameOrId("books_customers")
	r := core.NewRecord(col)
	r.Set("display_name", "Nobody's")
	r.Set("code", "NOB")
	if err := app.Save(r); err == nil {
		t.Fatal("a customer with no book saved while two books exist")
	} else if !strings.Contains(err.Error(), "Choose a book") {
		t.Fatalf("err = %v, want the choose-a-book refusal", err)
	}
}

// A Go writer that leaves book empty on a line gets the book of the row the
// line links to.
func TestBookScope_LineTakesItsParentsBook(t *testing.T) {
	app := newScopedApp(t)
	b := mkBook(t, app, "Second", "second", "none")
	acct := scopeAccount(t, app, b.Id)
	entry := scopeEntry(t, app, b.Id)
	line := saveRecord(t, app, "books_journal_lines", map[string]any{"entry": entry.Id, "account": acct.Id, "debit": 100})
	if line.GetString("book") != b.Id {
		t.Fatalf("line book = %q, want %q", line.GetString("book"), b.Id)
	}
}

func TestBookScope_RefusesALinkToAnotherBook(t *testing.T) {
	app := newScopedApp(t)
	b := mkBook(t, app, "Second", "second", "none")
	other := scopeAccount(t, app, defaultBookID(t, app))
	entry := scopeEntry(t, app, b.Id)
	col, _ := app.FindCollectionByNameOrId("books_journal_lines")
	line := core.NewRecord(col)
	line.Load(map[string]any{"book": b.Id, "entry": entry.Id, "account": other.Id, "debit": 100})
	if err := app.Save(line); err == nil {
		t.Fatal("a line in book B saved with an account of book A")
	} else if !strings.Contains(err.Error(), "different book") {
		t.Fatalf("err = %v, want the different-book refusal", err)
	}
}

func TestBookScope_BookCannotChange(t *testing.T) {
	app := newScopedApp(t)
	b := mkBook(t, app, "Second", "second", "none")
	c := saveRecord(t, app, "books_customers", map[string]any{"book": defaultBookID(t, app), "display_name": "Mover", "code": "MOV"})
	c.Set("book", b.Id)
	if err := app.Save(c); err == nil {
		t.Fatal("a customer moved to another book")
	} else if !strings.Contains(err.Error(), "cannot move") {
		t.Fatalf("err = %v, want the cannot-move refusal", err)
	}
}

// PocketBase keeps a created record's Original() as it was before the create,
// so a writer that saves a row again in the same flow (an adjustment, then its
// post) must still pass, and must still not move the row.
func TestBookScope_ARowSavedAgainAfterItsCreateKeepsItsBook(t *testing.T) {
	app := newScopedApp(t)
	b := mkBook(t, app, "Second", "second", "none")
	c := saveRecord(t, app, "books_customers", map[string]any{"book": defaultBookID(t, app), "display_name": "Again", "code": "AGN"})
	c.Set("display_name", "Again, renamed")
	if err := app.Save(c); err != nil {
		t.Fatalf("save the created row again: %v", err)
	}
	c.Set("book", b.Id)
	if err := app.Save(c); err == nil || !strings.Contains(err.Error(), "cannot move") {
		t.Fatalf("err = %v, want the cannot-move refusal", err)
	}
}
