package books

import (
	"errors"
	"strings"
	"testing"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

func newScopedApp(t *testing.T) core.App {
	t.Helper()
	return newBooksApp(t)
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

func saveCustomerErr(app core.App, fields map[string]any) error {
	col, err := app.FindCollectionByNameOrId("books_customers")
	if err != nil {
		return err
	}
	r := core.NewRecord(col)
	r.Load(fields)
	return app.Save(r)
}

func requireRefusal(t *testing.T, err error, want string) {
	t.Helper()
	if err == nil || !strings.Contains(err.Error(), want) {
		t.Fatalf("err = %v, want a refusal with %q", err, want)
	}
}

// book is a text field, so the hook itself refuses an id that names no book.
func TestBookScope_RefusesABookThatDoesNotExist(t *testing.T) {
	app := newScopedApp(t)
	err := saveCustomerErr(app, map[string]any{"book": "nosuchbook0000a", "display_name": "Ghost", "code": "GHO"})
	requireRefusal(t, err, "does not exist")
}

// A row written past the hooks may have no book. A row that takes its book
// from it gets none, and is refused rather than saved with an empty book.
func TestBookScope_RefusesAnEmptyBookFromALinkedRow(t *testing.T) {
	app := newScopedApp(t)
	mkBook(t, app, "Second", "second", "none")
	acct := scopeAccount(t, app, defaultBookID(t, app))
	if _, err := app.DB().NewQuery("UPDATE books_accounts SET book = '' WHERE id = {:id}").
		Bind(map[string]any{"id": acct.Id}).Execute(); err != nil {
		t.Fatal(err)
	}
	col, _ := app.FindCollectionByNameOrId("books_journal_lines")
	line := core.NewRecord(col)
	line.Load(map[string]any{"account": acct.Id, "debit": 100})
	requireRefusal(t, app.Save(line), "Choose a book")
}

// The cached book ids follow each write to books_books: a second book ends
// the one-book fill, a book that a transaction creates is usable inside it,
// and a rolled-back book is not cached.
func TestBookScope_CachedBooksFollowBookWrites(t *testing.T) {
	app := newScopedApp(t)
	saveRecord(t, app, "books_customers", map[string]any{"display_name": "Cached", "code": "CAC"})
	second := mkBook(t, app, "Second", "second", "none")
	requireRefusal(t, saveCustomerErr(app, map[string]any{"display_name": "No book", "code": "NOB"}), "Choose a book")
	if err := saveCustomerErr(app, map[string]any{"book": second.Id, "display_name": "In B", "code": "INB"}); err != nil {
		t.Fatalf("save a customer in the new book: %v", err)
	}

	var rolledBack string
	err := app.RunInTransaction(func(tx core.App) error {
		third := mkBook(t, tx, "Third", "third", "none")
		rolledBack = third.Id
		if err := saveCustomerErr(tx, map[string]any{"book": third.Id, "display_name": "In C", "code": "INC"}); err != nil {
			t.Fatalf("save a customer in a book the transaction created: %v", err)
		}
		return errors.New("roll back")
	})
	if err == nil {
		t.Fatal("the transaction did not roll back")
	}
	requireRefusal(t, saveCustomerErr(app, map[string]any{"book": rolledBack, "display_name": "In C", "code": "INC"}), "does not exist")
}

// A load that reads the books before a book write commits, and decides to
// store after the commit, must not cache the old set.
func TestBookScope_LoadThatOverlapsABookCommitIsNotCached(t *testing.T) {
	app := newScopedApp(t)
	cache := bookSetCacheOf(app)
	cache.mu.Lock()
	cache.books = nil
	cache.mu.Unlock()

	col, err := app.FindCollectionByNameOrId("books_books")
	if err != nil {
		t.Fatal(err)
	}
	created := make(chan struct{})
	commit := make(chan struct{})
	txDone := make(chan error)
	go func() {
		txDone <- app.RunInTransaction(func(tx core.App) error {
			r := core.NewRecord(col)
			r.Load(map[string]any{"name": "Second", "slug": "second", "default_level": "none"})
			err := tx.Save(r)
			close(created)
			if err != nil {
				return err
			}
			<-commit
			return nil
		})
	}()
	<-created

	var txErr error
	cache.mu.Lock()
	cache.afterLoad = func() {
		close(commit)
		txErr = <-txDone
	}
	cache.mu.Unlock()
	books, err := bookSetOf(app)
	cache.mu.Lock()
	cache.afterLoad = nil
	cache.mu.Unlock()
	if err != nil {
		t.Fatal(err)
	}
	if txErr != nil {
		t.Fatalf("create the second book: %v", txErr)
	}
	if len(books.ids) != 1 {
		t.Fatalf("the load saw %d books, want the 1 committed before the write", len(books.ids))
	}

	books, err = bookSetOf(app)
	if err != nil {
		t.Fatal(err)
	}
	if len(books.ids) != 2 || books.only != "" {
		t.Fatalf("after the commit the set has %d books (only %q), want 2", len(books.ids), books.only)
	}
}

// While any book write is in flight no load is cached, also when an earlier
// overlapping write has already ended. A load inside the write's transaction
// sees the uncommitted book, so it must not be cached either.
func TestBookScope_OverlappingBookWritesKeepTheCacheEmpty(t *testing.T) {
	app := newScopedApp(t)
	cache := bookSetCacheOf(app)
	col, err := app.FindCollectionByNameOrId("books_books")
	if err != nil {
		t.Fatal(err)
	}
	first, second := core.NewRecord(col), core.NewRecord(col)
	cache.beginWrite(first)
	cache.beginWrite(second)
	cache.endWrite(first)
	if _, err := bookSetOf(app); err != nil {
		t.Fatal(err)
	}
	if books, _ := cache.cached(); books != nil {
		t.Fatal("a load was cached while a book write was in flight")
	}
	cache.endWrite(second)
	cache.endWrite(second) // an end with no start is ignored
	if _, err := bookSetOf(app); err != nil {
		t.Fatal(err)
	}
	if books, _ := cache.cached(); books == nil {
		t.Fatal("a load was not cached after every book write ended")
	}

	inTxCount := 0
	err = app.RunInTransaction(func(tx core.App) error {
		mkBook(t, tx, "Phantom", "phantom", "none")
		inTx, err := bookSetOf(tx)
		if err != nil {
			return err
		}
		inTxCount = len(inTx.ids)
		if books, _ := cache.cached(); books != nil {
			t.Fatal("a load inside a book write's transaction was cached")
		}
		return errors.New("roll back")
	})
	if err == nil || inTxCount != 2 {
		t.Fatalf("the transaction saw %d books (err %v), want 2 and a rollback", inTxCount, err)
	}
	books, err := bookSetOf(app)
	if err != nil {
		t.Fatal(err)
	}
	if len(books.ids) != 1 || books.only == "" {
		t.Fatalf("after the rollback the set has %d books, want the 1 committed", len(books.ids))
	}
	// The rollback ends the write, so the cache works again.
	if cached, _ := cache.cached(); cached == nil {
		t.Fatal("a load after the rollback was not cached")
	}
}
