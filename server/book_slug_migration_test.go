package books

import (
	"testing"

	"tinycld.org/core/rlstest"
)

// defaultSlugAfter53 migrates up to 2100000053, names the business, applies the rest
// and returns the default book's slug.
func defaultSlugAfter53(t *testing.T, businessName string) string {
	t.Helper()
	before := stageMigrations(t, "", "2100000053")
	after := stageMigrations(t, "2100000053", "~")
	app := rlstest.NewAssembledApp(t, before)
	settings, err := app.FindRecordById("books_settings", "bookssettings01")
	if err != nil {
		t.Fatalf("settings: %v", err)
	}
	settings.Set("business_name", businessName)
	if err := app.Save(settings); err != nil {
		t.Fatalf("save settings: %v", err)
	}
	rlstest.Apply(t, app, after)
	books, err := app.FindAllRecords("books_books")
	if err != nil || len(books) != 1 {
		t.Fatalf("books: %v, %d rows", err, len(books))
	}
	return books[0].GetString("slug")
}

func TestDefaultBookSlug_AReservedNameGetsBooksAppended(t *testing.T) {
	if got := defaultSlugAfter53(t, "Sales"); got != "sales-books" {
		t.Fatalf("slug = %q, want sales-books", got)
	}
	if got := defaultSlugAfter53(t, "Settings!"); got != "settings-books" {
		t.Fatalf("slug = %q, want settings-books", got)
	}
}

func TestDefaultBookSlug_AFreeNameIsKept(t *testing.T) {
	if got := defaultSlugAfter53(t, "Acme Widgets, Inc."); got != "acme-widgets-inc" {
		t.Fatalf("slug = %q, want acme-widgets-inc", got)
	}
	if got := defaultSlugAfter53(t, ""); got != "main" {
		t.Fatalf("slug = %q, want main", got)
	}
}
