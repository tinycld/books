package books

import (
	"database/sql"
	"errors"
	"fmt"
	"net/http"
	"testing"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tests"
	"github.com/pocketbase/dbx"
)

const booksRecordsURL = "/api/collections/books_books/records"

// bookBySlug is the book with slug, or nil when there is none.
func bookBySlug(t testing.TB, app core.App, slug string) *core.Record {
	t.Helper()
	r, err := app.FindFirstRecordByData("books_books", "slug", slug)
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	if err != nil {
		t.Fatalf("find book %q: %v", slug, err)
	}
	return r
}

func TestBookLifecycle_ABooksAdminCreatesABookWithSettingsAndSequences(t *testing.T) {
	app := newBooksApp(t)
	admin := mkUser(t, app, "member")
	makeBooksAdmin(t, app, admin)
	apiReq{
		method: http.MethodPost,
		url:    booksRecordsURL,
		token:  tokenFor(t, admin),
		body:   `{"name":"Second","slug":"second","default_level":"none"}`,
		want:   http.StatusOK,
		after: func(t testing.TB, app *tests.TestApp) {
			book := bookBySlug(t, app, "second")
			if book == nil {
				t.Fatal("no book was made")
			}
			settings, err := app.FindAllRecords("books_settings", dbx.HashExp{"book": book.Id})
			if err != nil || len(settings) != 1 {
				t.Fatalf("settings rows of the new book = %d (err %v), want 1", len(settings), err)
			}
			for field, want := range freshSettings {
				if got := settings[0].Get(field); fmt.Sprint(got) != fmt.Sprint(want) {
					t.Errorf("settings %s = %v, want %v", field, got, want)
				}
			}
			seqs, err := app.FindAllRecords("books_doc_sequences", dbx.HashExp{"book": book.Id})
			if err != nil || len(seqs) != len(freshSequences) || len(seqs) != 18 {
				t.Fatalf("sequences of the new book = %d (err %v), want 18", len(seqs), err)
			}
			byType := map[string]*core.Record{}
			for _, s := range seqs {
				byType[s.GetString("doc_type")] = s
			}
			for _, want := range freshSequences {
				got := byType[want.docType]
				if got == nil {
					t.Errorf("no %s sequence", want.docType)
					continue
				}
				if got.GetString("prefix") != want.prefix || got.GetInt("next_number") != want.nextNumber {
					t.Errorf("%s sequence = %q %d, want %q %d", want.docType,
						got.GetString("prefix"), got.GetInt("next_number"), want.prefix, want.nextNumber)
				}
			}
		},
	}.run(t, app)
}

func TestBookLifecycle_OnlyABooksAdminCreatesABook(t *testing.T) {
	app := newBooksApp(t)
	bookAdmin := mkUser(t, app, "member")
	addMember(t, app, defaultBookID(t, app), bookAdmin, "admin")
	apiReq{
		method: http.MethodPost,
		url:    booksRecordsURL,
		token:  tokenFor(t, bookAdmin),
		body:   `{"name":"Second","slug":"second","default_level":"none"}`,
		want:   http.StatusBadRequest,
		after: func(t testing.TB, app *tests.TestApp) {
			if bookBySlug(t, app, "second") != nil {
				t.Fatal("a per-book admin made a book")
			}
		},
	}.run(t, app)
}

func TestBookLifecycle_ReservedAndBadSlugsAreRefused(t *testing.T) {
	for _, slug := range []string{"settings", "setup", "index", "Has Space", ""} {
		t.Run(slug, func(t *testing.T) {
			app := newBooksApp(t)
			admin := mkUser(t, app, "member")
			makeBooksAdmin(t, app, admin)
			apiReq{
				method:  http.MethodPost,
				url:     booksRecordsURL,
				token:   tokenFor(t, admin),
				body:    `{"name":"Second","slug":"` + slug + `","default_level":"none"}`,
				want:    http.StatusBadRequest,
				content: []string{"Choose another slug."},
			}.run(t, app)
		})
	}
}

func TestBookLifecycle_TheSlugCannotChange(t *testing.T) {
	app := newBooksApp(t)
	admin := mkUser(t, app, "member")
	makeBooksAdmin(t, app, admin)
	b := mkBook(t, app, "Second", "second", "none")
	token := tokenFor(t, admin)
	apiSeq(t, app,
		apiReq{method: http.MethodPatch, url: booksRecordsURL + "/" + b.Id, token: token,
			body: `{"slug":"renamed"}`, want: http.StatusNotFound},
		apiReq{method: http.MethodPatch, url: booksRecordsURL + "/" + b.Id, token: token,
			body: `{"name":"Renamed"}`, want: http.StatusOK, content: []string{`"name":"Renamed"`, `"slug":"second"`}},
	)
	// Go and a superuser skip the rule; the hook holds for them.
	b = reload(t, app, "books_books", b.Id)
	b.Set("slug", "renamed")
	requireRefused(t, app.Save(b), "A book's slug cannot change.")
}

// A record this process created has no original after its create, so the
// guard reads the stored slug: the same object saves again with a new name,
// and a new slug is still refused.
func TestBookLifecycle_TheSlugGuardReadsTheStoredSlug(t *testing.T) {
	app := newBooksApp(t)
	b := mkBook(t, app, "Second", "second", "none")
	b.Set("name", "Second Renamed")
	if err := app.Save(b); err != nil {
		t.Fatalf("save the created book with a new name: %v", err)
	}
	if got := reload(t, app, "books_books", b.Id).GetString("name"); got != "Second Renamed" {
		t.Errorf("name = %q, want the new name", got)
	}
	b.Set("slug", "renamed")
	requireRefused(t, app.Save(b), msgBookSlugFixed)
	if got := reload(t, app, "books_books", b.Id).GetString("slug"); got != "second" {
		t.Errorf("slug = %q, want second", got)
	}
}

func TestBookLifecycle_AnArchivedBookIsReadOnly(t *testing.T) {
	app := newBooksApp(t)
	// The default book gives everyone bookkeeper; make it private so the
	// member's only write access is in B.
	mustSetFields(t, app, "books_books", defaultBookID(t, app), map[string]any{"default_level": "none"})
	b := mkBook(t, app, "Second", "second", "none")
	keeper := mkUser(t, app, "member")
	addMember(t, app, b.Id, keeper, "bookkeeper")
	bookAdmin := mkUser(t, app, "member")
	addMember(t, app, b.Id, bookAdmin, "admin")

	mustSetFields(t, app, "books_books", b.Id, map[string]any{"archived": true})
	access, err := app.FindFirstRecordByFilter("books_access", "user = {:u} && book = {:b}",
		dbx.Params{"u": keeper.Id, "b": b.Id})
	if err != nil {
		t.Fatal(err)
	}
	if access.GetBool("can_write") || !access.GetBool("can_read") || access.GetString("level") != string(LevelReadOnly) {
		t.Fatalf("archived book: level %q can_read %v can_write %v, want read_only, true, false",
			access.GetString("level"), access.GetBool("can_read"), access.GetBool("can_write"))
	}
	// Go writers gate on levelInBook, which reads the same view.
	if l := userLevelOf(t, app, keeper, b.Id); l.CanWrite() {
		t.Errorf("levelInBook in an archived book = %s, want no write", l)
	}
	// An admin of the book keeps is_admin, so the book can be unarchived and
	// its members managed, but writes nothing.
	adminRow, err := app.FindFirstRecordByFilter("books_access", "user = {:u} && book = {:b}",
		dbx.Params{"u": bookAdmin.Id, "b": b.Id})
	if err != nil {
		t.Fatal(err)
	}
	if !adminRow.GetBool("is_admin") || adminRow.GetBool("can_write") {
		t.Errorf("archived book admin: is_admin %v can_write %v, want true, false",
			adminRow.GetBool("is_admin"), adminRow.GetBool("can_write"))
	}

	token := tokenFor(t, keeper)
	vendorBody := `{"book":"` + b.Id + `","display_name":"Archived Vendor","code":"ARCH"}`
	apiSeq(t, app,
		apiReq{method: http.MethodPost, url: "/api/collections/books_vendors/records", token: token,
			body: vendorBody, want: http.StatusBadRequest},
		apiReq{method: http.MethodGet, url: "/api/collections/books_vendors/records?filter=" + urlQuery("book='"+b.Id+"'"),
			token: token, want: http.StatusOK},
	)
	if n := countIn(t, app, "books_vendors", b.Id); n != 0 {
		t.Fatalf("%d vendors in the archived book, want 0", n)
	}

	mustSetFields(t, app, "books_books", b.Id, map[string]any{"archived": false})
	if l := userLevelOf(t, app, keeper, b.Id); !l.CanWrite() {
		t.Errorf("levelInBook after unarchive = %s, want write", l)
	}
	if _, err := newVendor(app, map[string]any{"book": b.Id, "display_name": "Back Vendor", "code": "BACK"}); err != nil {
		t.Fatalf("create a vendor after unarchive: %v", err)
	}
}

// A Go route that checks write access through levelInBook refuses a member
// whose only writable book is archived.
func TestBookLifecycle_AnArchivedBookRefusesAGoWriteRoute(t *testing.T) {
	app := newBooksApp(t)
	mustSetFields(t, app, "books_books", defaultBookID(t, app), map[string]any{"default_level": "none"})
	b := mkBook(t, app, "Second", "second", "none")
	keeper := mkUser(t, app, "member")
	addMember(t, app, b.Id, keeper, "bookkeeper")
	mustSetFields(t, app, "books_books", b.Id, map[string]any{"archived": true})
	apiReq{
		method:  http.MethodPost,
		url:     "/api/books/statements/preview",
		token:   tokenFor(t, keeper),
		body:    `{}`,
		want:    http.StatusForbidden,
		content: []string{msgStatementNoAccess},
		before:  func(e *core.ServeEvent) { bindStatementRoutes(e) },
	}.run(t, app)
}

func userLevelOf(t testing.TB, app core.App, user *core.Record, bookID string) Level {
	t.Helper()
	l, err := levelInBook(app, user, bookID)
	if err != nil {
		t.Fatal(err)
	}
	return l
}

func TestBookLifecycle_DeleteOnlyAnEmptyBookAndNeverTheLast(t *testing.T) {
	app := newBooksApp(t)
	// The settings and sequence guards refuse a delete; a book's delete
	// passes them.
	registerSettingsGuard(app)
	registerSequenceGuard(app)
	admin := mkUser(t, app, "member")
	makeBooksAdmin(t, app, admin)
	main := defaultBookID(t, app)
	b := mkBook(t, app, "Second", "second", "none")
	vendor, err := newVendor(app, map[string]any{"book": b.Id, "display_name": "Kept Vendor", "code": "KEPT"})
	if err != nil {
		t.Fatal(err)
	}
	c := mkBook(t, app, "Third", "third", "none")
	if countIn(t, app, "books_settings", c.Id) != 1 || countIn(t, app, "books_doc_sequences", c.Id) != 18 {
		t.Fatal("the new book has no settings or sequences")
	}
	token := tokenFor(t, admin)
	apiSeq(t, app,
		apiReq{method: http.MethodDelete, url: booksRecordsURL + "/" + b.Id, token: token,
			want: http.StatusBadRequest, content: []string{"Only an empty book can be deleted."}},
		apiReq{method: http.MethodDelete, url: booksRecordsURL + "/" + c.Id, token: token, want: http.StatusNoContent},
		apiReq{method: http.MethodDelete, url: "/api/collections/books_vendors/records/" + vendor.Id, token: token,
			want: http.StatusNoContent},
		apiReq{method: http.MethodDelete, url: booksRecordsURL + "/" + b.Id, token: token, want: http.StatusNoContent},
		apiReq{method: http.MethodDelete, url: booksRecordsURL + "/" + main, token: token,
			want: http.StatusBadRequest, content: []string{"The last book cannot be deleted."}},
	)
	for _, id := range []string{b.Id, c.Id} {
		for _, col := range []string{"books_settings", "books_doc_sequences"} {
			if n := countIn(t, app, col, id); n != 0 {
				t.Errorf("%d %s rows of a deleted book are left", n, col)
			}
		}
	}
	if bookBySlug(t, app, "main") == nil {
		t.Fatal("the last book was deleted")
	}
}

// completeSetup saves a book's settings with setup completed, which adds its
// retained-earnings account.
func completeSetup(t testing.TB, app core.App, bookID string) {
	t.Helper()
	s := settingsOf(t, app, bookID)
	s.Set("setup_completed", true)
	if err := app.Save(s); err != nil {
		t.Fatalf("complete setup of %s: %v", bookID, err)
	}
}

// A book whose setup is done holds a chart (copied or made by hand) and a
// retained-earnings account. No record uses them, so the book is empty and
// its delete takes them with it.
func TestBookLifecycle_ASetUpBookWithNoRecordsIsDeleted(t *testing.T) {
	env := newLedgerEnv(t)
	app := env.app
	bank := mkAccount(t, app, "Bank accounts", "bank", "checking")
	saveRecord(t, app, "books_accounts", map[string]any{
		"name": "Operating", "type": "bank", "detail_type": "checking", "currency": "USD", "parent": bank.Id,
	})
	copied := copyInto(t, app, "accounts")
	completeSetup(t, app, copied)
	byHand := mkBook(t, app, "By hand", "by-hand", "none").Id
	bookAccounts(t, app, byHand, "x")
	completeSetup(t, app, byHand)

	for _, id := range []string{copied, byHand} {
		re := rowIn(t, app, "books_accounts", id, "detail_type", detailRetainedEarnings)
		requireRefused(t, app.Delete(re), msgNeedsRetainedEarnings)
		if err := app.Delete(reload(t, app, "books_books", id)); err != nil {
			t.Fatalf("delete set-up book %s: %v", id, err)
		}
		for _, col := range append([]string{"books_accounts"}, bookStartRows...) {
			if n := countIn(t, app, col, id); n != 0 {
				t.Errorf("%d %s rows of the deleted book %s are left", n, col, id)
			}
		}
	}
	if n := countIn(t, app, "books_accounts", defaultBookID(t, app)); n == 0 {
		t.Error("the delete took the accounts of the book it copied from")
	}
}

// A posted transaction or a customer is a record of the book, so the book is
// not empty and keeps its chart.
func TestBookLifecycle_ASetUpBookWithRecordsIsRefused(t *testing.T) {
	env := newLedgerEnv(t)
	app := env.app
	posted := copyInto(t, app, "accounts")
	completeSetup(t, app, posted)
	mustPost(t, app, mkDraftIn(t, env, posted, "2026-06-15").Id, env.users.bookkeeper.Id)
	withCustomer := mkBook(t, app, "Customer", "customer", "none").Id
	completeSetup(t, app, withCustomer)
	if _, err := newCustomer(app, map[string]any{"book": withCustomer, "display_name": "Kept"}); err != nil {
		t.Fatal(err)
	}

	for _, id := range []string{posted, withCustomer} {
		accounts := countIn(t, app, "books_accounts", id)
		requireRefused(t, app.Delete(reload(t, app, "books_books", id)), msgBookNotEmpty)
		if n := countIn(t, app, "books_accounts", id); n != accounts {
			t.Errorf("book %s has %d accounts after a refused delete, want %d", id, n, accounts)
		}
	}
}

// Copied tax rates and products are records that use the book's accounts, so
// a copied book with no transactions is not empty and keeps its chart.
func TestBookLifecycle_ACopiedBookWithTaxRatesAndProductsIsRefused(t *testing.T) {
	env := newLedgerEnv(t)
	app := env.app
	liability := mkAccount(t, app, "Sales tax payable", "other_current_liability", "sales_tax_payable")
	mkTaxRate(t, app, "State 5%", 50000, mkTaxAgency(t, app, "State", liability))
	if _, err := newProduct(app, inventoryItem(env, nil)); err != nil {
		t.Fatal(err)
	}
	copied := copyInto(t, app, "accounts", "tax_rates", "products")
	completeSetup(t, app, copied)
	for _, col := range []string{"books_tax_rates", "books_products"} {
		if countIn(t, app, col, copied) == 0 {
			t.Fatalf("the copy holds no %s", col)
		}
	}
	accounts := countIn(t, app, "books_accounts", copied)

	requireRefused(t, app.Delete(reload(t, app, "books_books", copied)), msgBookNotEmpty)
	if n := countIn(t, app, "books_accounts", copied); n != accounts {
		t.Errorf("the copy has %d accounts after a refused delete, want %d", n, accounts)
	}
	if bookBySlug(t, app, "copy") == nil {
		t.Error("the refused delete removed the book")
	}
}

func TestBookLifecycle_NoneLevelBooksAreNotListedInAccess(t *testing.T) {
	app := newBooksApp(t)
	member := mkUser(t, app, "member")
	b := mkBook(t, app, "Second", "second", "none")
	apiReq{
		method: http.MethodGet,
		url:    "/api/collections/books_access/records",
		token:  tokenFor(t, member),
		want:   http.StatusOK,
		// The one row is the default book's: B, at none, is not listed.
		content: []string{`"totalItems":1`, `"book":"` + defaultBookID(t, app) + `"`},
	}.run(t, app)
	if b.Id == defaultBookID(t, app) {
		t.Fatal("B is the default book")
	}
}

func mustSetFields(t testing.TB, app core.App, collection, id string, fields map[string]any) {
	t.Helper()
	if err := setFields(t, app, collection, id, fields); err != nil {
		t.Fatalf("update %s %s: %v", collection, id, err)
	}
}

// An archived book is read-only for its admins too (Q39): the admin-only write
// rules refuse, the member rules stay open, and after a books admin
// unarchives the book its admin writes again.
func TestBookLifecycle_AnArchivedBookRefusesItsAdmin(t *testing.T) {
	app := newBooksApp(t)
	b := mkBook(t, app, "Second", "second", "none")
	bookAdmin := mkUser(t, app, "member")
	addMember(t, app, b.Id, bookAdmin, "admin")
	newcomer := mkUser(t, app, "member")
	booksAdmin := mkUser(t, app, "member")
	makeBooksAdmin(t, app, booksAdmin)
	mustSetFields(t, app, "books_books", b.Id, map[string]any{"archived": true})

	settings := settingsOf(t, app, b.Id)
	seq := rowIn(t, app, "books_doc_sequences", b.Id, "doc_type", "invoice")
	token := tokenFor(t, bookAdmin)
	override := `{"book":"` + b.Id + `","user":"` + bookAdmin.Id + `","reason":"Late fix","expires_at":"2099-01-01 00:00:00.000Z"}`
	apiSeq(t, app,
		apiReq{method: http.MethodPatch, url: "/api/collections/books_settings/records/" + settings.Id, token: token,
			body: `{"business_name":"Archived Co"}`, want: http.StatusNotFound},
		apiReq{method: http.MethodPatch, url: "/api/collections/books_doc_sequences/records/" + seq.Id, token: token,
			body: `{"next_number":5000}`, want: http.StatusNotFound},
		apiReq{method: http.MethodPost, url: "/api/collections/books_close_overrides/records", token: token,
			body: override, want: http.StatusBadRequest},
		apiReq{method: http.MethodPost, url: "/api/collections/books_book_members/records", token: token,
			body: `{"book":"` + b.Id + `","user":"` + newcomer.Id + `","role":"read_only"}`, want: http.StatusOK},
		apiReq{method: http.MethodPatch, url: booksRecordsURL + "/" + b.Id, token: tokenFor(t, booksAdmin),
			body: `{"archived":false}`, want: http.StatusOK},
		apiReq{method: http.MethodPatch, url: "/api/collections/books_settings/records/" + settings.Id, token: token,
			body: `{"business_name":"Back Co"}`, want: http.StatusOK, content: []string{`"business_name":"Back Co"`}},
		apiReq{method: http.MethodPost, url: "/api/collections/books_close_overrides/records", token: token,
			body: override, want: http.StatusOK},
	)
}

// Only a books admin changes a book, and nobody changes its copy request after
// the create.
func TestBookLifecycle_BookWritesFollowTheRules(t *testing.T) {
	app := newBooksApp(t)
	b := mkBook(t, app, "Second", "second", "none")
	bookAdmin := mkUser(t, app, "member")
	addMember(t, app, b.Id, bookAdmin, "admin")
	booksAdmin := mkUser(t, app, "member")
	makeBooksAdmin(t, app, booksAdmin)
	url := booksRecordsURL + "/" + b.Id
	member, admin := tokenFor(t, bookAdmin), tokenFor(t, booksAdmin)
	apiSeq(t, app,
		apiReq{method: http.MethodPatch, url: url, token: member, body: `{"name":"Renamed"}`, want: http.StatusNotFound},
		apiReq{method: http.MethodPatch, url: url, token: member, body: `{"archived":true}`, want: http.StatusNotFound},
		apiReq{method: http.MethodDelete, url: url, token: member, want: http.StatusNotFound},
		apiReq{method: http.MethodPatch, url: url, token: admin,
			body: `{"copy_from":"` + defaultBookID(t, app) + `"}`, want: http.StatusNotFound},
		apiReq{method: http.MethodPatch, url: url, token: admin, body: `{"copy_kinds":["accounts"]}`, want: http.StatusNotFound},
	)
	stored := reload(t, app, "books_books", b.Id)
	if stored.GetString("name") != "Second" || stored.GetBool("archived") || stored.GetString("copy_from") != "" ||
		len(stored.GetStringSlice("copy_kinds")) != 0 {
		t.Errorf("a refused write changed the book: %v", stored.PublicExport())
	}
}
