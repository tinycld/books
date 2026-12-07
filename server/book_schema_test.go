package books

import (
	"regexp"
	"slices"
	"strings"
	"testing"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

func TestBookSchema_DefaultBookFromSettings(t *testing.T) {
	app := newBooksApp(t)
	books, err := app.FindAllRecords("books_books")
	if err != nil {
		t.Fatalf("find books: %v", err)
	}
	if len(books) != 1 {
		t.Fatalf("books = %d, want 1 default book", len(books))
	}
	b := books[0]
	// A fresh install has no business name yet.
	if b.GetString("name") != "Books" || b.GetString("slug") != "main" {
		t.Fatalf("default book = %v", b.PublicExport())
	}
	if b.GetString("default_level") != "bookkeeper" || b.GetBool("archived") {
		t.Fatalf("default book access = %v", b.PublicExport())
	}
}

func TestBookSchema_MemberUniquePerBook(t *testing.T) {
	app := newBooksApp(t)
	user := mkUser(t, app, "member")
	book := defaultBookID(t, app)
	addMember(t, app, book, user, "read_only")
	col, _ := app.FindCollectionByNameOrId("books_book_members")
	dup := core.NewRecord(col)
	dup.Load(map[string]any{"book": book, "user": user.Id, "role": "admin"})
	if err := app.Save(dup); err == nil {
		t.Fatal("a second membership of the same user in the same book saved")
	}
}

func TestBookSchema_SlugIsUnique(t *testing.T) {
	app := newBooksApp(t)
	col, _ := app.FindCollectionByNameOrId("books_books")
	dup := core.NewRecord(col)
	dup.Load(map[string]any{"name": "Other", "slug": "main", "default_level": "none"})
	if err := app.Save(dup); err == nil {
		t.Fatal("a second book with slug main saved")
	}
}

// Every books base collection except the org-wide ones carries book, and the
// Go list the hooks use is exactly that set.
func TestBookSchema_EveryBaseCollectionHasBook(t *testing.T) {
	app := newBooksApp(t)
	cols, err := app.FindAllCollections(core.CollectionTypeBase)
	if err != nil {
		t.Fatalf("collections: %v", err)
	}
	orgWide := map[string]bool{"books_admins": true, "books_books": true, "books_book_members": true}
	var want []string
	for _, c := range cols {
		if !strings.HasPrefix(c.Name, "books_") || orgWide[c.Name] {
			continue
		}
		want = append(want, c.Name)
		// A text field, not a relation: the scope hook checks the id, so a save
		// pays no relation lookup (2100000054).
		f, ok := c.Fields.GetByName("book").(*core.TextField)
		if !ok || f.Max != 15 || f.Pattern != "^[a-z0-9]{15}$" || f.Required {
			t.Errorf("%s has no optional book text field of a record id", c.Name)
		}
	}
	got := slices.Clone(bookScopedCollections)
	slices.Sort(got)
	slices.Sort(want)
	if !slices.Equal(got, want) {
		t.Errorf("bookScopedCollections = %v\nwant %v", got, want)
	}
}

// globalUniqueKeys are the unique indexes keyed only by record ids of Books
// rows or by a public token. Those values are unique in the whole install, so
// these keys stay without book (GLOBAL_KEYS in migration 2100000054).
var globalUniqueKeys = []string{
	"idx_books_bank_categorizations_entry",
	"idx_books_bank_categorizations_txn",
	"idx_books_bank_connections_account",
	"idx_books_bank_file_contents_file",
	"idx_books_bank_match_lines_line",
	"idx_books_bank_matches_txn",
	"idx_books_bill_payment_lines_payment_bill",
	"idx_books_bin_stock_product_bin",
	"idx_books_deposit_items_deposit_line",
	"idx_books_deposit_items_posted_line",
	"idx_books_estimates_public_token",
	"idx_books_invoices_public_token",
	"idx_books_je_one_reversal",
	"idx_books_payment_applications_payment_invoice",
	"idx_books_reconciliation_lines_line",
	"idx_books_reconciliations_open",
	"idx_books_refund_receipt_credits_refund",
	"idx_books_vendor_refund_lines_refund_credit",
}

var indexNamePattern = regexp.MustCompile("(?i)\\bINDEX\\s+(?:IF\\s+NOT\\s+EXISTS\\s+)?[`\"]?(\\w+)")

// A business key that left out book would make two books collide (two books
// may both have invoice 1001 or account 1000). book is the last key column,
// so a lookup by the old columns alone still seeks the index. A key of ids or
// a token is unique in the whole install and stays as it was.
func TestBookSchema_UniqueIndexesIncludeBook(t *testing.T) {
	app := newBooksApp(t)
	seen := map[string]bool{}
	for _, name := range bookScopedCollections {
		c, err := app.FindCollectionByNameOrId(name)
		if err != nil {
			t.Fatalf("find %s: %v", name, err)
		}
		for _, idx := range c.Indexes {
			if !strings.HasPrefix(strings.ToUpper(idx), "CREATE UNIQUE INDEX") {
				continue
			}
			cols := indexColumns(idx)
			if len(cols) == 0 {
				t.Errorf("%s: no key columns in %s", name, idx)
				continue
			}
			idxName := indexNamePattern.FindStringSubmatch(idx)[1]
			if !slices.Contains(globalUniqueKeys, idxName) {
				if cols[len(cols)-1] != "book" {
					t.Errorf("%s: book is not the last key column of the business key %s", name, idx)
				}
				continue
			}
			seen[idxName] = true
			for _, col := range cols {
				if !isGlobalKeyColumn(app, c, col) {
					t.Errorf("%s: %s is not a record id or a token, so %s needs book", name, col, idx)
				}
			}
		}
	}
	for _, name := range globalUniqueKeys {
		if !seen[name] {
			t.Errorf("globalUniqueKeys names %s, which is no unique index", name)
		}
	}
	settings, _ := app.FindCollectionByNameOrId("books_settings")
	if !slices.Contains(settings.Indexes, "CREATE UNIQUE INDEX idx_books_settings_book ON books_settings (book)") {
		t.Errorf("books_settings indexes %q, want one settings row per book", settings.Indexes)
	}
}

// A covering index of the line tables must hold book: the rules read book on
// every line, and a line found through an index that lacks it also reads its
// table row, so the planner scans the table (migration 2100000057). Each
// keeps its place before the vendor index of its table, as migration
// 2100000036 made them, because the planner meets the indexes in that order.
func TestBookSchema_CoveringIndexesHoldBook(t *testing.T) {
	app := newBooksApp(t)
	cash, err := app.FindCollectionByNameOrId(cashLinesCollection)
	if err != nil {
		t.Fatal(err)
	}
	place := func(name string) int {
		return slices.IndexFunc(cash.Indexes, func(idx string) bool { return indexNamePattern.FindStringSubmatch(idx)[1] == name })
	}
	if cov, vendor := place("idx_books_cash_basis_lines_account_date_covering"), place("idx_books_cash_basis_lines_account_posted_vendor_date"); cov < 0 || vendor < 0 || cov > vendor {
		t.Errorf("%s indexes %q: want the covering index before the vendor index", cashLinesCollection, cash.Indexes)
	}
	for _, name := range []string{"idx_books_jlines_account_date_covering", "idx_books_cash_basis_lines_account_date_covering"} {
		var stmt string
		if err := app.DB().NewQuery("SELECT sql FROM sqlite_master WHERE type = 'index' AND name = {:n}").
			Bind(map[string]any{"n": name}).Row(&stmt); err != nil {
			t.Fatalf("read %s: %v", name, err)
		}
		if cols := indexColumns(stmt); len(cols) == 0 || cols[len(cols)-1] != bookField {
			t.Errorf("%s is %q, want book as its last column", name, stmt)
		}
	}
}

// isGlobalKeyColumn reports a column whose values are unique in the whole
// install: a relation to a Books row, a text field that holds a record id, or
// a public token. book itself is not one: it would make the key per book.
func isGlobalKeyColumn(app core.App, c *core.Collection, col string) bool {
	switch f := c.Fields.GetByName(col).(type) {
	case *core.RelationField:
		target, err := app.FindCollectionByNameOrId(f.CollectionId)
		return err == nil && isBookScoped(target.Name)
	case *core.TextField:
		return (f.Pattern == "^[a-z0-9]{15}$" && col != bookField) || col == "public_token"
	}
	return false
}

// indexColumns returns the key columns of CREATE INDEX text, split at the
// commas outside parentheses: "… ON t (a, lower(b), book) WHERE …" gives
// [a lower(b) book].
func indexColumns(idx string) []string {
	on := strings.Index(strings.ToUpper(idx), " ON ")
	if on < 0 {
		return nil
	}
	open := strings.Index(idx[on:], "(")
	if open < 0 {
		return nil
	}
	var cols []string
	depth, start := 0, on+open+1
	for i := on + open; i < len(idx); i++ {
		switch idx[i] {
		case '(':
			depth++
		case ',':
			if depth == 1 {
				cols = append(cols, strings.Trim(strings.TrimSpace(idx[start:i]), "`\""))
				start = i + 1
			}
		case ')':
			depth--
			if depth == 0 {
				return append(cols, strings.Trim(strings.TrimSpace(idx[start:i]), "`\""))
			}
		}
	}
	return nil
}
