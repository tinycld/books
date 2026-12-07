package books

import (
	"strings"
	"testing"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/dbx"
)

// A lookup by a business value (a name, a number, a code, a content hash, a
// detail type) reads only the book of the row being written, so two books may
// hold the same values and a row of one never takes the other's.

// secondBook adds book B, with its settings and sequences, beside the book the
// migrations create. Every user of the env is a bookkeeper in B by its default
// level. Rows saved after it must name their book: with two books the scope
// hook no longer fills one.
func secondBook(t testing.TB, app core.App) (a, b string) {
	t.Helper()
	return defaultBookID(t, app), mkBookWithSettings(t, app, "Second", "second", "bookkeeper").Id
}

// postServiceInvoiceIn posts an invoice of one untaxed service in a book, with
// its own customer, income account and service in that book.
func postServiceInvoiceIn(t testing.TB, ie *invoiceEnv, bookID, suffix string) *core.Record {
	t.Helper()
	app := ie.app
	income := saveRecord(t, app, "books_accounts", map[string]any{
		"book": bookID, "name": "Advice income " + suffix, "type": "income", "detail_type": "service_income",
	})
	service, err := newProduct(app, map[string]any{
		"book": bookID, "type": "service", "name": "Advice " + suffix, "income_account": income.Id,
	})
	if err != nil {
		t.Fatalf("save the service of book %s: %v", bookID, err)
	}
	customer, err := newCustomer(app, map[string]any{"book": bookID, "display_name": "Client " + suffix})
	if err != nil {
		t.Fatalf("save the customer of book %s: %v", bookID, err)
	}
	inv, err := newInvoice(app, customer, map[string]any{"book": bookID})
	if err != nil {
		t.Fatalf("save an invoice in book %s: %v", bookID, err)
	}
	mkInvoiceLine(t, app, inv, 0, item(service, 1, 45000, false))
	return mustPostInvoice(t, app, inv.Id, ie.users.bookkeeper.Id)
}

func TestBookLookups_EachBookGetsItsOwnControlAccounts(t *testing.T) {
	ie := newInvoiceEnv(t)
	a, b := secondBook(t, ie.app)
	invA := postServiceInvoiceIn(t, ie, a, "A")
	invB := postServiceInvoiceIn(t, ie, b, "B")

	receivables, err := ie.app.FindAllRecords("books_accounts", dbx.HashExp{"type": "accounts_receivable"})
	if err != nil {
		t.Fatal(err)
	}
	arOf := map[string]string{}
	for _, r := range receivables {
		arOf[r.GetString("book")] = r.Id
		// Book A's 1100 and name leave B's free: B gets the same, not a
		// blank number or "Accounts receivable 2".
		if r.GetString("number") != "1100" || r.GetString("name") != "Accounts receivable" {
			t.Errorf("A/R of book %s is %q %q, want \"1100\" \"Accounts receivable\"",
				r.GetString("book"), r.GetString("number"), r.GetString("name"))
		}
	}
	if len(receivables) != 2 || arOf[a] == "" || arOf[b] == "" {
		t.Fatalf("%d A/R accounts by book %v, want one in each book", len(receivables), arOf)
	}
	for _, tc := range []struct {
		inv  *core.Record
		book string
	}{{invA, a}, {invB, b}} {
		lines := entryLinesOf(t, ie.app, tc.inv.GetString("entry"))
		if len(lines) == 0 || lines[0].account != arOf[tc.book] {
			t.Errorf("invoice of book %s debits %v, want its own book's A/R %s", tc.book, lines, arOf[tc.book])
		}
	}
}

func TestBookLookups_ANameUsedInAnotherBookIsFree(t *testing.T) {
	env := newLedgerEnv(t)
	registerBinGuards(env.app)
	app := env.app
	a, b := secondBook(t, app)
	inBook := func(book string, fields map[string]any) map[string]any {
		fields["book"] = book
		return fields
	}
	// Each book's own accounts and agency, which the rows below name.
	type bookFixtures struct{ liability, income, agency *core.Record }
	fixturesOf := map[string]bookFixtures{}
	for _, book := range []string{a, b} {
		f := bookFixtures{
			liability: saveRecord(t, app, "books_accounts", inBook(book, map[string]any{
				"name": "Sales tax payable", "type": "other_current_liability", "detail_type": "sales_tax_payable",
			})),
			income: saveRecord(t, app, "books_accounts", inBook(book, map[string]any{
				"name": "Advice income", "type": "income", "detail_type": "service_income",
			})),
		}
		agency, err := newTaxAgency(app, inBook(book, map[string]any{"name": "Rate agency", "account": f.liability.Id}))
		if err != nil {
			t.Fatalf("save the rate agency of book %s: %v", book, err)
		}
		f.agency = agency
		fixturesOf[book] = f
	}

	cases := []struct {
		name, collection, refusal string
		fields                    func(book string) map[string]any
	}{
		{"vendor", "books_vendors", "A vendor named", func(book string) map[string]any {
			return inBook(book, map[string]any{"display_name": "Acme"})
		}},
		{"customer", "books_customers", "A customer named", func(book string) map[string]any {
			return inBook(book, map[string]any{"display_name": "Harbor"})
		}},
		{"product", "books_products", "A product or service named", func(book string) map[string]any {
			return inBook(book, map[string]any{
				"type": "service", "name": "Advice", "income_account": fixturesOf[book].income.Id,
			})
		}},
		{"tax agency", "books_tax_agencies", "An agency named", func(book string) map[string]any {
			return inBook(book, map[string]any{"name": "State DOR", "account": fixturesOf[book].liability.Id})
		}},
		{"tax rate", "books_tax_rates", "A tax rate or group named", func(book string) map[string]any {
			return inBook(book, map[string]any{"type": "rate", "name": "State 2.9%", "rate_ppm": 29000, "agency": fixturesOf[book].agency.Id})
		}},
		{"bin", "books_bins", "A bin location named", func(book string) map[string]any {
			return inBook(book, map[string]any{"name": "Aisle 3"})
		}},
		{"record code", "books_vendors", "Another vendor has the code", func(book string) map[string]any {
			return inBook(book, map[string]any{"display_name": "Coded " + book, "code": "SUPPLY"})
		}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if _, err := saveNew(app, tc.collection, tc.fields(a)); err != nil {
				t.Fatalf("save the %s in book A: %v", tc.name, err)
			}
			if _, err := saveNew(app, tc.collection, tc.fields(b)); err != nil {
				t.Errorf("the %s of book A refused the same one in book B: %v", tc.name, err)
			}
			second := tc.fields(a)
			if tc.name == "record code" {
				second["display_name"] = "Coded again"
			}
			_, err := saveNew(app, tc.collection, second)
			requireRefused(t, err, tc.refusal)
		})
	}

	// A generated code steps past only its own book's codes.
	vendorB, err := app.FindFirstRecordByFilter("books_vendors", "display_name = 'Acme' && book = {:b}", dbx.Params{"b": b})
	if err != nil {
		t.Fatal(err)
	}
	if got := vendorB.GetString("code"); got != "ACME" {
		t.Errorf("book B's Acme has the code %q, want ACME", got)
	}
}

func TestBookLookups_RetainedEarningsOncePerBook(t *testing.T) {
	env := newLedgerEnv(t)
	app := env.app
	a, b := secondBook(t, app)
	for _, book := range []string{a, b} {
		if err := setFields(t, app, "books_settings", settingsOf(t, app, book).Id, map[string]any{"setup_completed": true}); err != nil {
			t.Fatalf("complete the setup of book %s: %v", book, err)
		}
	}
	for _, book := range []string{a, b} {
		rows, err := app.FindAllRecords("books_accounts", dbx.HashExp{"book": book, "detail_type": detailRetainedEarnings})
		if err != nil || len(rows) != 1 {
			t.Errorf("book %s has %d retained-earnings accounts (err %v), want 1", book, len(rows), err)
			continue
		}
		// Book A's number and name leave B's free.
		if rows[0].GetString("number") != "3900" || rows[0].GetString("name") != "Retained earnings" {
			t.Errorf("retained earnings of book %s is %q %q, want \"3900\" \"Retained earnings\"",
				book, rows[0].GetString("number"), rows[0].GetString("name"))
		}
	}
	_, err := saveNew(app, "books_accounts", map[string]any{
		"book": a, "name": "More retained earnings", "type": "equity", "detail_type": detailRetainedEarnings,
	})
	requireRefused(t, err, msgSecondRetainedEarnings)
}

func TestBookLookups_DefaultTaxRatePerBook(t *testing.T) {
	env := newLedgerEnv(t)
	app := env.app
	a, b := secondBook(t, app)
	rateOf := map[string]*core.Record{}
	for _, book := range []string{a, b} {
		account := saveRecord(t, app, "books_accounts", map[string]any{
			"book": book, "name": "Sales tax payable", "type": "other_current_liability", "detail_type": "sales_tax_payable",
		})
		agency, err := newTaxAgency(app, map[string]any{"book": book, "name": "State DOR", "account": account.Id})
		if err != nil {
			t.Fatalf("save the agency of book %s: %v", book, err)
		}
		rate, err := newTaxRate(app, map[string]any{
			"book": book, "type": "rate", "name": "State 2.9%", "rate_ppm": 29000, "agency": agency.Id,
		})
		if err != nil {
			t.Fatalf("save the rate of book %s: %v", book, err)
		}
		rateOf[book] = rate
	}
	for _, book := range []string{a, b} {
		if err := setTaxRate(t, app, rateOf[book].Id, map[string]any{"is_default": true}); err != nil {
			t.Fatalf("make the rate of book %s the default: %v", book, err)
		}
	}
	for _, book := range []string{a, b} {
		if !reload(t, app, "books_tax_rates", rateOf[book].Id).GetBool("is_default") {
			t.Errorf("the default rate of book %s lost its default", book)
		}
	}
}

func TestBookLookups_OpeningBalancesOncePerBook(t *testing.T) {
	env := newLedgerEnv(t)
	app := env.app
	a, b := secondBook(t, app)
	for _, book := range []string{a, b} {
		bank, _ := bookAccounts(t, app, book, "opening")
		equity := saveRecord(t, app, "books_accounts", map[string]any{
			"book": book, "name": "Opening Balance Equity", "type": "equity", "detail_type": "opening_balance_equity",
		})
		entry, err := saveNew(app, "books_journal_entries", map[string]any{
			"book": book, "date": "2026-01-01", "status": "draft", "doc_type": "journal", "origin": originOpeningBalance,
		})
		if err != nil {
			t.Fatalf("save the opening entry of book %s: %v", book, err)
		}
		for i, l := range []ln{{bank, 5000, 0}, {equity, 0, 5000}} {
			saveRecord(t, app, "books_journal_lines", map[string]any{
				"entry": entry.Id, "account": l.account.Id, "debit": l.debit, "credit": l.credit, "position": i,
			})
		}
		mustPost(t, app, entry.Id, env.users.bookkeeper.Id)
	}
	_, err := saveNew(app, "books_journal_entries", map[string]any{
		"book": a, "date": "2026-01-02", "status": "draft", "doc_type": "journal", "origin": originOpeningBalance,
	})
	requireRefused(t, err, "Opening balances are already entered")
}

func TestBookLookups_ACloseOverrideOpensOnlyItsBook(t *testing.T) {
	env := newLedgerEnv(t)
	app := env.app
	a, b := secondBook(t, app)
	poster := env.users.bookkeeper.Id
	setCloseDate(t, app, a, "2026-06-30")
	setCloseDate(t, app, b, "2026-06-30")
	ov := grantOverride(t, app, a, env.users.bookkeeper, time.Now().Add(time.Hour))
	posted := mustPost(t, app, mkDraftIn(t, env, a, "2026-06-15").Id, poster)
	if got := posted.GetString("close_override"); got != ov.Id {
		t.Errorf("book A's post names the override %q, want %s", got, ov.Id)
	}
	requireRefused(t, setStatus(app, mkDraftIn(t, env, b, "2026-06-15").Id, statusPosted, poster), "closed through")
}

func TestBookLookups_APendingAutoReversalBlocksOnlyItsBook(t *testing.T) {
	env := newLedgerEnv(t)
	app := env.app
	accrual(t, env, "2026-06-30", "2026-07-01")
	a, b := secondBook(t, app)
	if err := setFields(t, app, "books_settings", settingsOf(t, app, b).Id, map[string]any{"close_date": "2026-07-31"}); err != nil {
		t.Errorf("book A's pending auto-reversal blocked closing book B: %v", err)
	}
	requireRefused(t, setFields(t, app, "books_settings", settingsOf(t, app, a).Id, map[string]any{"close_date": "2026-07-31"}),
		"reverses automatically on 2026-07-01")
}

func TestBookLookups_TheSameBankFileImportsIntoEachBook(t *testing.T) {
	env := newBankEnv(t)
	app := env.app
	savingsA := env.savings(t)
	_, b := secondBook(t, app)
	checkingB := saveRecord(t, app, "books_accounts", map[string]any{
		"book": b, "name": "Second Checking", "number": "1000", "type": "bank", "detail_type": "checking",
	})
	connectionB := saveRecord(t, app, "books_bank_connections", map[string]any{"book": b, "account": checkingB.Id})
	connectionA2 := saveRecord(t, app, "books_bank_connections", map[string]any{"book": savingsA.GetString("book"), "account": savingsA.Id})

	fileA := saveBankFileBytes(t, app, env.connection.Id, "sep.csv", "csv", bankCSV)
	requireCounts(t, mustImport(t, app, csvImport(fileA.Id, 2, 3, 4)), 3, 0)
	fileB := saveBankFileBytes(t, app, connectionB.Id, "sep.csv", "csv", bankCSV)
	requireCounts(t, mustImport(t, app, csvImport(fileB.Id, 2, 3, 4)), 3, 0)

	_, err := storeBankFile(app, connectionA2.Id, "copy.csv", "csv", bankCSV, sha256Hex([]byte(bankCSV)), bankFileStatusUploaded)
	requireRefused(t, err, "sep.csv was already uploaded to 1000 Business Checking on "+uploadDay(t, app, fileA.Id)+".")
	if strings.Contains(err.Error(), "Second Checking") {
		t.Errorf("the refusal in book A names book B's account: %v", err)
	}
}
