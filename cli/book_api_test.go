package cli

import (
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"

	"tinycld.org/cli/exitcode"
)

// Only book_api.go calls the server. Any other file that does would skip the book.
func TestOnlyBookAPICallsTheServer(t *testing.T) {
	raw := regexp.MustCompile(`\bclient\.(ListRecords|ListAll|GetRecord|CreateRecord|CreateRecordMultipart|UpdateRecord|DeleteRecord|PostMultipart|PostMultipartFields|DownloadToFile)\b|\.(GetJSON|PostJSON|PatchJSON|PostStream|DoStream|Do|Delete|Get)\(ctx|\.(GetJSON|PostJSON|PatchJSON|PostStream)\(`)
	files, _ := filepath.Glob("*.go")
	for _, name := range files {
		if strings.HasSuffix(name, "_test.go") || name == "book_api.go" {
			continue
		}
		data, err := os.ReadFile(name)
		if err != nil {
			t.Fatal(err)
		}
		for i, line := range strings.Split(string(data), "\n") {
			if raw.MatchString(line) {
				t.Errorf("%s:%d calls the server outside book_api.go: %s", name, i+1, strings.TrimSpace(line))
			}
		}
	}
}

// secondBookFake is a fake with the books main (the fake's own) and second.
func secondBookFake(t *testing.T) *fakeBooks {
	f := newFakeBooks(t)
	f.add("books_books", secondBook.ID, map[string]any{"slug": "second", "name": "Second", "archived": false})
	return f
}

func TestBookAPI_ARecordOfAnotherBookIsNotFound(t *testing.T) {
	f := secondBookFake(t)
	f.add("books_customers", "custsecond00001", map[string]any{"book": secondBook.ID, "display_name": "Other book"})
	c := f.serve()
	for _, args := range [][]string{
		{"books", "customers", "show", "custsecond00001", "--book", "main"},
		{"books", "customers", "deactivate", "custsecond00001", "--book", "main"},
		{"books", "customers", "delete", "custsecond00001", "--yes", "--book", "main"},
	} {
		_, _, err := runCmd(t, c, "", args...)
		if exitcode.Of(err) != exitcode.NotFound || !strings.Contains(err.Error(), "is not in book main") {
			t.Errorf("%v: err = %v (exit %d), want exit 5 that says the book", args, err, exitcode.Of(err))
		}
	}
	if f.lastPatch != nil || len(f.deleted) != 0 {
		t.Errorf("a write was sent for another book's record: patch %v, deleted %v", f.lastPatch, f.deleted)
	}
}

// A command reads a document before it changes it, so batchIn's own check is
// tested here with the batch alone.
func TestBookAPI_ABatchThatChangesAnotherBooksRowSendsNothing(t *testing.T) {
	f := journal(t)
	c := f.serve()
	ops := []batchOp{
		createOp("books_journal_lines", "lines[0]", map[string]any{"id": "linenew00000001", "entry": "entrydraft00001"}),
		// A row this batch creates is not stored yet: it is not checked.
		updateOp("books_journal_lines", "linenew00000001", "lines[0]", map[string]any{"memo": "x"}),
		updateOp("books_journal_entries", "entrydraft00001", "entry", map[string]any{"memo": "x"}),
		deleteOp("books_journal_lines", "linedraft000002", "lines[1]"),
	}
	err := batchIn(t.Context(), c, secondBook, ops, nil)
	if exitcode.Of(err) != exitcode.NotFound || !strings.Contains(err.Error(), "books_journal_entries entrydraft00001 is not in book second") {
		t.Fatalf("err = %v (exit %d), want exit 5 that names the entry", err, exitcode.Of(err))
	}
	if len(f.batches) != 0 {
		t.Errorf("a batch was sent: %v", f.batches)
	}
	if err := batchIn(t.Context(), c, mainBook, ops[3:], nil); err != nil {
		t.Fatalf("the same changes in main: %v", err)
	}
	if len(f.batches) != 1 {
		t.Errorf("batches = %d, want 1", len(f.batches))
	}
}

func TestBookAPI_EveryListNamesTheBook(t *testing.T) {
	cases := []struct {
		fake       func(*testing.T) *fakeBooks
		args       []string
		collection string
	}{
		{newFakeBooks, []string{"books", "customers", "list"}, "books_customers"},
		{newFakeBooks, []string{"books", "invoices", "list"}, "books_invoices"},
		{reconcileFake, []string{"books", "reconcile", "list"}, reconciliationsCollection},
		{inventoryFake, []string{"books", "inventory", "moves"}, stockMovesCollection},
	}
	want := `book = "` + fakeBookID + `"`
	for _, tc := range cases {
		f := tc.fake(t)
		listJSON(t, f, tc.args...)
		if len(f.listed[tc.collection]) == 0 {
			t.Errorf("%v: no list of %s", tc.args, tc.collection)
		}
		for collection, queries := range f.listed {
			if collection == booksCollection {
				continue
			}
			for _, q := range queries {
				if filter := q.Get("filter"); !strings.HasPrefix(filter, want) {
					t.Errorf("%v: the filter of %s is %q, want it to start with %s", tc.args, collection, filter, want)
				}
			}
		}
	}
}

func TestBookAPI_ABatchPutsTheBookOnEveryCreate(t *testing.T) {
	f := journal(t)
	fixedIDs(t, "entrynew0000001")
	if _, _, err := runCmd(t, f.serve(), newEntry, "books", "journal-entries", "add", "--input", "-"); err != nil {
		t.Fatal(err)
	}
	if len(f.batches) != 1 || len(f.batches[0]) != 3 {
		t.Fatalf("batches = %v, want one of the entry and its two lines", f.batches)
	}
	if len(f.createdBooks) != 3 {
		t.Fatalf("created books = %v, want 3", f.createdBooks)
	}
	for i, b := range f.createdBooks {
		if b != fakeBookID {
			t.Errorf("create %d names book %v, want %s", i, b, fakeBookID)
		}
	}
}

func TestBookAPI_AReportRunNamesTheBook(t *testing.T) {
	f := reportsFake(t)
	f.reports.pages = []string{reportPageOne}
	runJSON(t, f, "", "books.trial_balance")
	if len(f.reports.runBooks) != 1 || f.reports.runBooks[0] != fakeBookID {
		t.Errorf("the run named book %v, want %s", f.reports.runBooks, fakeBookID)
	}
}

func TestBookFlag_ActsInTheNamedBook(t *testing.T) {
	f := secondBookFake(t)
	f.add("books_customers", "custmain0000001", map[string]any{"display_name": "Main customer", "inactive": false, "sort_key": "main"})
	f.add("books_customers", "custsecond00001", map[string]any{"book": secondBook.ID, "display_name": "Second customer", "inactive": false, "sort_key": "second"})
	got := listJSON(t, f, "books", "customers", "list", "--book", "second")
	if len(got.Items) != 1 || got.Items[0]["display_name"] != "Second customer" {
		t.Errorf("customers of second = %v, want the second customer alone", got.Items)
	}
	if _, _, err := runCmd(t, f.serve(), `{"display_name": "New"}`, "books", "customers", "add", "--input", "-", "--book", "second"); err != nil {
		t.Fatal(err)
	}
	if f.lastCreateBook != secondBook.ID {
		t.Errorf("the create named book %v, want %s", f.lastCreateBook, secondBook.ID)
	}
}

// The book clause holds for every alternative of a filter: a top-level || goes
// in parentheses, and a || inside quotes or parentheses does not count.
func TestInBook(t *testing.T) {
	for _, tc := range []struct{ filter, want string }{
		{``, bookClause},
		{`inactive = false`, bookClause + ` && inactive = false`},
		{`a = "x" || b = "y"`, bookClause + ` && (a = "x" || b = "y")`},
		{`a = "x || y" && (b ~ "1" || c ~ "1")`, bookClause + ` && a = "x || y" && (b ~ "1" || c ~ "1")`},
		{`a = "x\" || y"`, bookClause + ` && a = "x\" || y"`},
	} {
		if got := inBook(mainBook, tc.filter); got != tc.want {
			t.Errorf("inBook(%q) = %q, want %q", tc.filter, got, tc.want)
		}
	}
}
