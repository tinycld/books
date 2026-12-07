package books

import (
	"errors"
	"image/color"
	"strings"
	"testing"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/dbx"

	"tinycld.org/core/changesignal"
)

// A share sync that fails fails the reset, and the reset rolls back whole:
// the second book and its member are still there.
func TestDemoReset_AFailedShareSyncFailsTheReset(t *testing.T) {
	app := newBooksApp(t)
	member := mkUser(t, app, "member")
	b := mkBook(t, app, "Second", "second", "none")
	addMember(t, app, b.Id, member, "read_only")
	fault := errors.New("the share sync failed")
	reset := func(txApp core.App) error {
		return resetBookSyncing(txApp, func(core.App) error { return fault })
	}

	if err := app.RunInTransaction(reset); !errors.Is(err, fault) {
		t.Fatalf("resetBook = %v, want the share sync's error", err)
	}
	if n, _ := app.CountRecords("books_books"); n != 2 {
		t.Errorf("%d books after the failed reset, want 2: the reset did not roll back", n)
	}
	if n, _ := app.CountRecords("books_book_members", dbx.HashExp{"book": b.Id}); n != 1 {
		t.Errorf("%d members of the second book after the failed reset, want 1", n)
	}
}

// The reset empties the tables and writes the settings in SQL, which no
// record hook sees, so it signals each table it wrote: a live screen open
// on the demo reloads.
func TestDemoReset_SignalsTheTablesItWritesInSQL(t *testing.T) {
	changesignal.ResetForTesting()
	t.Cleanup(changesignal.ResetForTesting)
	app := newBooksApp(t)
	changesignal.Register(app)
	saveRecord(t, app, "books_vendors", map[string]any{"book": defaultBookID(t, app), "display_name": "Vendor", "code": "VA"})
	user := mkUser(t, app, "member")
	vendors := rlListen(t, app, changesignal.Topic("books_vendors"), user)
	settings := rlListen(t, app, changesignal.Topic("books_settings"), user)
	vendors.drain(2 * changesignal.Window)
	settings.drain(2 * changesignal.Window)

	if err := app.RunInTransaction(resetBook); err != nil {
		t.Fatal(err)
	}
	vendors.next(t)
	settings.next(t)
}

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

	book := reload(t, app, "books_books", defaultBookID(t, app))
	for _, f := range book.Collection().Fields {
		name := f.GetName()
		// id and slug stay as the install made them.
		if name == "id" || name == "slug" || f.Type() == core.FieldTypeAutodate {
			continue
		}
		want, ok := freshBook[name]
		if !ok {
			t.Errorf("freshBook has no %s (new install: %#v)", name, book.Get(name))
			continue
		}
		got := book.Get(name)
		if kinds, isSlice := got.([]string); isSlice {
			if len(kinds) != 0 || want != "[]" {
				t.Errorf("freshBook[%s] = %#v, new install has %#v", name, want, got)
			}
			continue
		}
		if !sameValue(got, want) {
			t.Errorf("freshBook[%s] = %#v, new install has %#v", name, want, got)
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

// A demo returns to a new install, which has one book: the reset keeps the
// oldest book, with its id, and deletes every other book with its rows and
// stored files.
func TestDemoReset_ResetsTheOldestBookAndDeletesTheOthers(t *testing.T) {
	app := newBooksApp(t)
	a := defaultBookID(t, app)
	saveRecord(t, app, "books_vendors", map[string]any{"book": a, "display_name": "Vendor of A", "code": "VA"})
	if _, err := app.DB().Update("books_settings", dbx.Params{"business_name": "A Co", "currency": "EUR"},
		dbx.HashExp{"book": a}).Execute(); err != nil {
		t.Fatal(err)
	}
	if _, err := app.DB().Update("books_doc_sequences", dbx.Params{"prefix": "A-", "next_number": 55},
		dbx.HashExp{"book": a}).Execute(); err != nil {
		t.Fatal(err)
	}
	b := mkBook(t, app, "Second", "second", "read_only")
	saveRecord(t, app, "books_vendors", map[string]any{"book": b.Id, "display_name": "Vendor of B", "code": "VB"})
	setBookLogo(t, app, b.Id, brandPNG(t, color.RGBA{R: 255, A: 255}))
	bLogo := settingsOf(t, app, b.Id)
	// A demo admin renamed, closed and archived the kept book.
	kept := reload(t, app, "books_books", a)
	slug := kept.GetString("slug")
	kept.Set("name", "Visitor Books")
	kept.Set("default_level", "none")
	kept.Set("archived", true)
	kept.Set("sort", 4)
	if err := app.Save(kept); err != nil {
		t.Fatalf("change the kept book: %v", err)
	}

	if err := app.RunInTransaction(resetBook); err != nil {
		t.Fatal(err)
	}

	var books []string
	if err := app.DB().Select("id").From("books_books").Column(&books); err != nil {
		t.Fatal(err)
	}
	if len(books) != 1 || books[0] != a {
		t.Fatalf("books after the reset: %v, want only the oldest book %s", books, a)
	}
	kept = reload(t, app, "books_books", a)
	if kept.GetString("name") != "Books" || kept.GetString("default_level") != "bookkeeper" ||
		kept.GetBool("archived") || kept.GetInt("sort") != 0 || kept.GetString("slug") != slug ||
		kept.GetString("copy_from") != "" || len(kept.GetStringSlice("copy_kinds")) != 0 {
		t.Errorf("the kept book after the reset: %v, want the new-install values and slug %q", kept.PublicExport(), slug)
	}
	for _, table := range bookScopedCollections {
		var n int
		if err := app.DB().Select("COUNT(*)").From(table).Where(dbx.Not(dbx.HashExp{"book": a})).Row(&n); err != nil {
			t.Fatalf("%s: %v", table, err)
		}
		if n != 0 {
			t.Errorf("%s: %d rows of a deleted book left", table, n)
		}
	}
	if n, _ := app.CountRecords("books_vendors"); n != 0 {
		t.Errorf("%d vendors left, want 0", n)
	}
	fsys, err := app.NewFilesystem()
	if err != nil {
		t.Fatal(err)
	}
	defer fsys.Close()
	if ok, err := fsys.Exists(bLogo.BaseFilesPath() + "/" + bLogo.GetString("logo")); err != nil || ok {
		t.Errorf("the deleted book's logo is still stored (exists %v, err %v)", ok, err)
	}
	if set, err := bookSetOf(app); err != nil || set.only != a {
		t.Errorf("the book-set cache names %+v (err %v), want only %s", set, err, a)
	}

	settings := mainSettings(t, app)
	for name, want := range freshSettings {
		if !sameValue(settings.Get(name), want) {
			t.Errorf("settings %s = %#v, want %#v", name, settings.Get(name), want)
		}
	}
	seqs, err := app.FindAllRecords("books_doc_sequences", dbx.HashExp{"book": a})
	if err != nil {
		t.Fatal(err)
	}
	if len(seqs) != len(freshSequences) {
		t.Errorf("%d sequences in the kept book, want %d", len(seqs), len(freshSequences))
	}
	fresh := map[string]freshSequence{}
	for _, seq := range freshSequences {
		fresh[seq.docType] = seq
	}
	for _, r := range seqs {
		want := fresh[r.GetString("doc_type")]
		if r.GetString("prefix") != want.prefix || r.GetInt("next_number") != want.nextNumber {
			t.Errorf("%s sequence %q %d, want %q %d", r.GetString("doc_type"),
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

// The reset changes levels by SQL, which runs no record hook, so it syncs the
// report shares itself. It deletes every book but the oldest and puts that
// book's default level back to bookkeeper, so it only ever adds a level to a
// user with Books access: a member of a deleted book keeps a share through
// the kept book, and a user who read no book gets one.
func TestDemoReset_SyncsTheReportShares(t *testing.T) {
	app := newSharesApp(t)
	mkUser(t, app, "owner")
	member := mkUser(t, app, "member")
	reader := mkUser(t, app, "member")
	kept := reload(t, app, "books_books", defaultBookID(t, app))
	kept.Set("default_level", "none")
	saveOrFail(t, app, kept)
	b := mkBook(t, app, "Second", "second", "none")
	addMember(t, app, b.Id, member, "read_only")
	report := shipReports(t, app)
	requireViewer(t, app, report, member, "a member of the second book before the reset")
	requireNoShare(t, app, report, reader, "a user who reads no book before the reset")

	if err := app.RunInTransaction(resetBook); err != nil {
		t.Fatal(err)
	}
	requireViewer(t, app, report, member, "a member of the deleted book after the reset")
	requireViewer(t, app, report, reader, "a user of the kept book after the reset")
}
