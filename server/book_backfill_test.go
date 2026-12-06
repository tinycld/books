package books

import (
	"os"
	"path/filepath"
	"testing"

	"tinycld.org/core/rlstest"
)

// stageMigrations copies the books migrations with names in [from, to) into a
// temp dir, so a test can migrate a database part of the way, add data, and
// then apply the rest the way an upgrade does.
func stageMigrations(t *testing.T, from, to string) string {
	t.Helper()
	src := rlstest.MigrationsDir(t, "../pb-migrations")
	entries, err := os.ReadDir(src)
	if err != nil {
		t.Fatalf("read migrations: %v", err)
	}
	dst := t.TempDir()
	for _, e := range entries {
		name := e.Name()
		if filepath.Ext(name) != ".js" || name < from || name >= to {
			continue
		}
		body, err := os.ReadFile(filepath.Join(src, name))
		if err != nil {
			t.Fatalf("read %s: %v", name, err)
		}
		if err := os.WriteFile(filepath.Join(dst, name), body, 0o600); err != nil {
			t.Fatalf("write %s: %v", name, err)
		}
	}
	return dst
}

func TestBookBackfill_ExistingRowsJoinTheDefaultBook(t *testing.T) {
	before := stageMigrations(t, "", "2100000053")
	after := stageMigrations(t, "2100000053", "~")
	app := rlstest.NewAssembledApp(t, before)

	settings, err := app.FindRecordById("books_settings", "bookssettings01")
	if err != nil {
		t.Fatalf("settings: %v", err)
	}
	settings.Set("business_name", "Acme Widgets, Inc.")
	if err := app.Save(settings); err != nil {
		t.Fatalf("save settings: %v", err)
	}
	seq, err := app.FindRecordById("books_doc_sequences", "booksseqinvoice")
	if err != nil {
		t.Fatalf("invoice sequence: %v", err)
	}
	seq.Set("next_number", 1042)
	if err := app.Save(seq); err != nil {
		t.Fatalf("save sequence: %v", err)
	}
	customer := saveRecord(t, app, "books_customers", map[string]any{"display_name": "Old Customer", "code": "OC"})

	rlstest.Apply(t, app, after)

	book, err := app.FindFirstRecordByData("books_books", "slug", "acme-widgets-inc")
	if err != nil {
		t.Fatalf("default book from business name: %v", err)
	}
	if book.GetString("name") != "Acme Widgets, Inc." {
		t.Fatalf("book name = %q", book.GetString("name"))
	}
	for _, name := range bookScopedCollections {
		rows, err := app.FindRecordsByFilter(name, "book = ''", "", 1, 0)
		if err != nil {
			t.Fatalf("%s: %v", name, err)
		}
		if len(rows) > 0 {
			t.Errorf("%s still has a row with no book after the upgrade", name)
		}
	}
	c, _ := app.FindRecordById("books_customers", customer.Id)
	if c.GetString("book") != book.Id {
		t.Errorf("customer book = %q, want %q", c.GetString("book"), book.Id)
	}
	seq, _ = app.FindRecordById("books_doc_sequences", "booksseqinvoice")
	if seq.GetInt("next_number") != 1042 {
		t.Errorf("invoice next_number = %d, want 1042", seq.GetInt("next_number"))
	}
}
