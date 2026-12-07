package books

import (
	"net/http"
	"slices"
	"testing"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tests"
	"github.com/pocketbase/dbx"
)

// newCopyEnv is a ledger env: the account, product and tax guards are bound,
// so every copied row passes them.
func newCopyEnv(t *testing.T) *ledgerEnv {
	t.Helper()
	return newLedgerEnv(t)
}

// copyInto creates book "copy" from the default book with kinds.
func copyInto(t testing.TB, app core.App, kinds ...string) string {
	t.Helper()
	return saveRecord(t, app, "books_books", map[string]any{
		"name": "Copy", "slug": "copy", "default_level": "none",
		"copy_from": defaultBookID(t, app), "copy_kinds": kinds,
	}).Id
}

// rowIn is the one row of collection in book whose field is value.
func rowIn(t testing.TB, app core.App, collection, book, field, value string) *core.Record {
	t.Helper()
	rows, err := app.FindAllRecords(collection, dbx.HashExp{"book": book, field: value})
	if err != nil {
		t.Fatal(err)
	}
	if len(rows) != 1 {
		t.Fatalf("%d %s rows in book %s with %s = %q, want 1", len(rows), collection, book, field, value)
	}
	return rows[0]
}

func requireAllInBook(t testing.TB, app core.App, collection, book string, want int) {
	t.Helper()
	if n := countIn(t, app, collection, book); int(n) != want {
		t.Errorf("%d %s rows in the copy, want %d", n, collection, want)
	}
}

func TestBookCopy_AccountsKeepTheirTreeInTheNewBook(t *testing.T) {
	env := newCopyEnv(t)
	a := defaultBookID(t, env.app)
	bank := mkAccount(t, env.app, "Bank accounts", "bank", "checking")
	saveRecord(t, env.app, "books_accounts", map[string]any{
		"name": "Operating", "type": "bank", "detail_type": "checking", "currency": "USD", "parent": bank.Id,
	})
	inA := countIn(t, env.app, "books_accounts", a)

	b := copyInto(t, env.app, "accounts")
	requireAllInBook(t, env.app, "books_accounts", b, int(inA))
	parent := rowIn(t, env.app, "books_accounts", b, "name", "Bank accounts")
	child := rowIn(t, env.app, "books_accounts", b, "name", "Operating")
	if child.GetString("parent") != parent.Id {
		t.Errorf("copied child's parent = %s, want the copied parent %s", child.GetString("parent"), parent.Id)
	}
	if child.GetString("full_name") != "Bank accounts:Operating" {
		t.Errorf("copied child's full name = %q", child.GetString("full_name"))
	}
	if parent.Id == bank.Id {
		t.Error("the copy is the source row")
	}
	// The source is untouched.
	if n := countIn(t, env.app, "books_accounts", a); n != inA {
		t.Errorf("source accounts = %d, want %d", n, inA)
	}
}

func TestBookCopy_TaxGroupRatesPointAtTheCopies(t *testing.T) {
	env := newCopyEnv(t)
	liability := mkAccount(t, env.app, "Sales tax payable", "other_current_liability", "sales_tax_payable")
	agency := mkTaxAgency(t, env.app, "State", liability)
	r1 := mkTaxRate(t, env.app, "State 5%", 50000, agency)
	r2 := mkTaxRate(t, env.app, "City 1%", 10000, agency)
	mkTaxGroup(t, env.app, "Combined", r1, r2)

	b := copyInto(t, env.app, "accounts", "tax_rates")
	bAgency := rowIn(t, env.app, "books_tax_agencies", b, "name", "State")
	bLiability := rowIn(t, env.app, "books_accounts", b, "name", "Sales tax payable")
	if bAgency.GetString("account") != bLiability.Id {
		t.Errorf("copied agency's account = %s, want the copied account %s", bAgency.GetString("account"), bLiability.Id)
	}
	b1 := rowIn(t, env.app, "books_tax_rates", b, "name", "State 5%")
	b2 := rowIn(t, env.app, "books_tax_rates", b, "name", "City 1%")
	if b1.GetString("agency") != bAgency.Id || b2.GetString("agency") != bAgency.Id {
		t.Error("a copied rate does not name the copied agency")
	}
	group := rowIn(t, env.app, "books_tax_rates", b, "name", "Combined")
	got := group.GetStringSlice("components")
	slices.Sort(got)
	want := []string{b1.Id, b2.Id}
	slices.Sort(want)
	if !slices.Equal(got, want) {
		t.Errorf("copied group's rates = %v, want the copies %v", got, want)
	}
}

func TestBookCopy_ProductsDropVendorBinAndStock(t *testing.T) {
	env := newCopyEnv(t)
	vendor := mkVendor(t, env.app, "Parts Supply")
	bin := mkBin(t, env.app, "Shelf A", false)
	widget, err := newProduct(env.app, inventoryItem(env, map[string]any{
		"preferred_vendor": vendor.Id, "default_bin": bin.Id,
	}))
	if err != nil {
		t.Fatal(err)
	}
	// The stock is a fixture, written past the hooks: the copy must not carry it.
	if _, err := env.app.DB().NewQuery("UPDATE books_products SET quantity_on_hand = 5, stock_value = 2500, " +
		"opening_quantity = 5, opening_value = 2500, opening_date = '2026-01-01', quantity_on_po = 2 WHERE id = {:id}").
		Bind(dbx.Params{"id": widget.Id}).Execute(); err != nil {
		t.Fatal(err)
	}
	widget = reload(t, env.app, "books_products", widget.Id)

	b := copyInto(t, env.app, "products")
	copied := rowIn(t, env.app, "books_products", b, "name", "Widget")
	if copied.GetString("preferred_vendor") != "" || copied.GetString("default_bin") != "" {
		t.Errorf("copy keeps vendor %q bin %q, want none", copied.GetString("preferred_vendor"), copied.GetString("default_bin"))
	}
	for _, f := range []string{"quantity_on_hand", "stock_value", "opening_quantity", "opening_value", "quantity_on_po"} {
		if copied.GetFloat(f) != 0 {
			t.Errorf("copy %s = %v, want 0", f, copied.GetFloat(f))
		}
	}
	if copied.GetString("opening_date") != "" {
		t.Errorf("copy opening_date = %q, want empty", copied.GetString("opening_date"))
	}
	for _, f := range []string{"income_account", "expense_account", "asset_account"} {
		src := reload(t, env.app, "books_accounts", widget.GetString(f))
		dst := reload(t, env.app, "books_accounts", copied.GetString(f))
		if dst.GetString("book") != b || dst.GetString("name") != src.GetString("name") {
			t.Errorf("copy %s = %s (book %s), want B's copy of %s", f, dst.Id, dst.GetString("book"), src.GetString("name"))
		}
	}
	requireAllInBook(t, env.app, "books_vendors", b, 0)
	requireAllInBook(t, env.app, "books_bins", b, 0)
}

// Only a books admin creates a book, and a books admin reads every book, so no
// caller can name an existing book it cannot read: the create rule's source
// term refuses a copy_from that names no book.
func TestBookCopy_ACopyFromAMissingBookIsRefusedByTheRule(t *testing.T) {
	app := newBooksApp(t)
	admin := mkUser(t, app, "member")
	makeBooksAdmin(t, app, admin)
	apiReq{
		method:  http.MethodPost,
		url:     booksRecordsURL,
		token:   tokenFor(t, admin),
		body:    `{"name":"Copy","slug":"copy","default_level":"none","copy_from":"nosuchbook0000a","copy_kinds":["accounts"]}`,
		want:    http.StatusBadRequest,
		content: []string{"Failed to create record."},
		after: func(t testing.TB, app *tests.TestApp) {
			if bookBySlug(t, app, "copy") != nil {
				t.Fatal("a book was made from a missing source")
			}
		},
	}.run(t, app)
}

// A guard that refuses a row partway through the copy rolls back the whole
// create: no book, settings, sequences or copied rows are left.
func TestBookCopy_AFailedCopyLeavesNothing(t *testing.T) {
	env := newCopyEnv(t)
	service := mkService(t, env.app, "Consulting", env.revenue)
	// A row a guard refuses, written past the hooks: a product whose income
	// account is an expense account.
	if _, err := env.app.DB().NewQuery("UPDATE books_products SET income_account = {:a} WHERE id = {:id}").
		Bind(dbx.Params{"a": env.rent.Id, "id": service.Id}).Execute(); err != nil {
		t.Fatal(err)
	}
	count := func(table string) int {
		var n int
		// table is one of the literal names below.
		if err := env.app.DB().NewQuery("SELECT count(*) FROM " + table).Row(&n); err != nil {
			t.Fatal(err)
		}
		return n
	}
	tables := []string{"books_books", "books_settings", "books_doc_sequences", "books_accounts", "books_products"}
	before := map[string]int{}
	for _, table := range tables {
		before[table] = count(table)
	}
	col, err := env.app.FindCollectionByNameOrId("books_books")
	if err != nil {
		t.Fatal(err)
	}
	r := core.NewRecord(col)
	r.Load(map[string]any{
		"name": "Copy", "slug": "copy", "default_level": "none",
		"copy_from": defaultBookID(t, env.app), "copy_kinds": []string{"products"},
	})
	if err := env.app.Save(r); err == nil {
		t.Fatal("the copy of a product with an expense income account was accepted")
	}
	for _, table := range tables {
		if got := count(table); got != before[table] {
			t.Errorf("%s holds %d rows after the failed copy, want %d", table, got, before[table])
		}
	}
	if bookBySlug(t, env.app, "copy") != nil {
		t.Error("the failed copy left its book")
	}
}

// Go and a superuser skip the rule, so the hook refuses a missing source.
func TestBookCopy_AMissingSourceIsRefusedInGo(t *testing.T) {
	app := newBooksApp(t)
	col, err := app.FindCollectionByNameOrId("books_books")
	if err != nil {
		t.Fatal(err)
	}
	r := core.NewRecord(col)
	r.Load(map[string]any{"name": "Copy", "slug": "copy", "default_level": "none", "copy_from": "nosuchbook0000a"})
	requireRefused(t, app.Save(r), "The book to copy from does not exist.")
	if bookBySlug(t, app, "copy") != nil {
		t.Fatal("a book was made from a missing source")
	}
}

func TestBookCopy_TheNewBookTakesTheSourcesCurrencyAndFiscalMonth(t *testing.T) {
	app := newBooksApp(t)
	if _, err := app.DB().NewQuery("UPDATE books_settings SET currency = 'CAD', fiscal_year_start_month = 4 WHERE book = {:b}").
		Bind(dbx.Params{"b": defaultBookID(t, app)}).Execute(); err != nil {
		t.Fatal(err)
	}
	b := copyInto(t, app)
	s := settingsOf(t, app, b)
	if s.GetString("currency") != "CAD" || s.GetInt("fiscal_year_start_month") != 4 {
		t.Errorf("copy settings = %s, month %d; want CAD, 4", s.GetString("currency"), s.GetInt("fiscal_year_start_month"))
	}
	book := reload(t, app, "books_books", b)
	if book.GetString("copy_from") != "" || len(book.GetStringSlice("copy_kinds")) != 0 {
		t.Errorf("the saved book keeps copy_from %q copy_kinds %v, want both empty",
			book.GetString("copy_from"), book.GetStringSlice("copy_kinds"))
	}
}
