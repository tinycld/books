package books

import (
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
		f, ok := c.Fields.GetByName("book").(*core.RelationField)
		if !ok || f.CollectionId != "pbc_books_books" || f.MaxSelect != 1 {
			t.Errorf("%s has no book relation to books_books", c.Name)
		}
	}
	got := slices.Clone(bookScopedCollections)
	slices.Sort(got)
	slices.Sort(want)
	if !slices.Equal(got, want) {
		t.Errorf("bookScopedCollections = %v\nwant %v", got, want)
	}
}

// A unique key that left out book would make two books collide (two books
// may both have invoice 1001 or account 1000). book is the last key column,
// so a lookup by the old columns alone still seeks the index.
func TestBookSchema_UniqueIndexesIncludeBook(t *testing.T) {
	app := newBooksApp(t)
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
			if len(cols) == 0 || cols[len(cols)-1] != "book" {
				t.Errorf("%s: book is not the last key column of the unique index %s", name, idx)
			}
		}
	}
	settings, _ := app.FindCollectionByNameOrId("books_settings")
	if !slices.Contains(settings.Indexes, "CREATE UNIQUE INDEX idx_books_settings_book ON books_settings (book)") {
		t.Errorf("books_settings indexes %q, want one settings row per book", settings.Indexes)
	}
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
