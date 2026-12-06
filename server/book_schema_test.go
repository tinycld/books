package books

import (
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
