package books

import (
	"strings"
	"testing"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/dbx"
)

// The fresh values must be what a newly migrated database holds, field by
// field: a migration that adds a settings field or a sequence fails here.
func TestDemoResetFreshValuesMatchANewInstall(t *testing.T) {
	app := newBooksApp(t)

	settings := mainSettings(t, app)
	fields := map[string]bool{}
	for _, f := range settings.Collection().Fields {
		name := f.GetName()
		// book is the id of the install's own book, which the reset keeps.
		if name == "id" || name == "book" || f.Type() == core.FieldTypeAutodate {
			continue
		}
		fields[name] = true
		want, ok := freshSettings[name]
		if !ok {
			t.Errorf("freshSettings has no %s (new install: %#v)", name, settings.Get(name))
			continue
		}
		if !sameValue(settings.Get(name), want) {
			t.Errorf("freshSettings[%s] = %#v, new install has %#v", name, want, settings.Get(name))
		}
	}
	for name := range freshSettings {
		if !fields[name] {
			t.Errorf("freshSettings has %s, which books_settings does not", name)
		}
	}

	rows, err := app.FindAllRecords("books_doc_sequences")
	if err != nil {
		t.Fatal(err)
	}
	if len(rows) != len(freshSequences) {
		t.Errorf("%d sequences in a new install, freshSequences has %d", len(rows), len(freshSequences))
	}
	fresh := map[string]freshSequence{}
	for _, seq := range freshSequences {
		fresh[seq.docType] = seq
	}
	if len(fresh) != len(freshSequences) {
		t.Errorf("freshSequences names a document type twice")
	}
	for _, r := range rows {
		docType := r.GetString("doc_type")
		want, ok := fresh[docType]
		if !ok {
			t.Errorf("freshSequences has no %s", docType)
			continue
		}
		if r.GetString("prefix") != want.prefix || r.GetInt("next_number") != want.nextNumber {
			t.Errorf("%s: new install %q %d, freshSequences %q %d", docType,
				r.GetString("prefix"), r.GetInt("next_number"), want.prefix, want.nextNumber)
		}
	}
}

// sameValue compares a record value with a dbx param: numbers come back as
// float64 from a record.
func sameValue(got, want any) bool {
	if n, ok := want.(int); ok {
		f, isFloat := got.(float64)
		return isFloat && f == float64(n)
	}
	return got == want
}

func TestDemoResetEmptiesTheBook(t *testing.T) {
	ae := newAttachEnv(t)
	app := ae.app
	bill := ae.postedBill(t)
	file := mustStoreAttachment(t, app, map[string]any{"bill": bill.Id}, "bill", "receipt.pdf")
	setCloseDate(t, app, defaultBookID(t, app), "2020-12-31")
	if _, err := app.DB().Update("books_settings", dbx.Params{"business_name": "Visitor Co", "setup_completed": true},
		dbx.HashExp{"book": defaultBookID(t, app)}).Execute(); err != nil {
		t.Fatal(err)
	}
	if _, err := app.DB().Update("books_doc_sequences", dbx.Params{"prefix": "X-", "next_number": 77},
		dbx.HashExp{"id": "booksseqinvoice"}).Execute(); err != nil {
		t.Fatal(err)
	}
	for id, resource := range map[string]string{"auditbooks00001": "books_bills", "auditother00001": "contacts"} {
		if _, err := app.DB().Insert("audit_logs", dbx.Params{"id": id, "action": "create", "resource_type": resource}).Execute(); err != nil {
			t.Fatal(err)
		}
	}

	if err := app.RunInTransaction(resetBook); err != nil {
		t.Fatal(err)
	}

	collections, err := app.FindAllCollections(core.CollectionTypeBase)
	if err != nil {
		t.Fatal(err)
	}
	for _, c := range collections {
		if !strings.HasPrefix(c.Name, "books_") || c.Name == "books_settings" || c.Name == "books_doc_sequences" || c.Name == "books_books" {
			continue
		}
		if n, err := app.CountRecords(c); err != nil || n != 0 {
			t.Errorf("%s: %d rows left (%v)", c.Name, n, err)
		}
	}
	if storedFileExists(t, app, file) {
		t.Error("the attachment's file is still in storage")
	}

	settings := mainSettings(t, app)
	if settings.GetString("book") != defaultBookID(t, app) {
		t.Errorf("settings book = %q, want the book the install had", settings.GetString("book"))
	}
	for name, want := range freshSettings {
		if !sameValue(settings.Get(name), want) {
			t.Errorf("settings %s = %#v, want %#v", name, settings.Get(name), want)
		}
	}
	seq := reload(t, app, "books_doc_sequences", "booksseqinvoice")
	if seq.GetString("prefix") != "" || seq.GetInt("next_number") != 1001 {
		t.Errorf("invoice sequence %q %d, want the new-install values", seq.GetString("prefix"), seq.GetInt("next_number"))
	}

	var left []string
	if err := app.DB().Select("resource_type").From("audit_logs").Column(&left); err != nil {
		t.Fatal(err)
	}
	if len(left) != 1 || left[0] != "contacts" {
		t.Errorf("audit rows left: %v, want only the contacts row", left)
	}
}
