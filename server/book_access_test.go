package books

import (
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"testing"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/hook"
	"github.com/pocketbase/dbx"
)

func levelIn(t *testing.T, app core.App, user *core.Record, bookID string) Level {
	t.Helper()
	row, err := app.FindFirstRecordByFilter("books_access", "user = {:u} && book = {:b}",
		dbx.Params{"u": user.Id, "b": bookID})
	if err != nil {
		t.Fatalf("access row: %v", err)
	}
	return Level(row.GetString("level"))
}

func urlQuery(s string) string {
	return url.QueryEscape(s)
}

// fileInvoiceEntriesInTheirBook stands in for the phase 2 posting engine,
// which files a document's journal entry under the document's book. Today the
// entry links no Books row (its document is a text id), so with two books the
// scope hook cannot pick its book and refuses the post. Its priority runs it
// ahead of the scope hook.
func fileInvoiceEntriesInTheirBook(app core.App) {
	app.OnRecordCreate("books_journal_entries").Bind(&hook.Handler[*core.RecordEvent]{
		Priority: -1,
		Func: func(e *core.RecordEvent) error {
			if e.Record.GetString("book") == "" && e.Record.GetString("doc_type") == "invoice" {
				inv, err := e.App.FindRecordById("books_invoices", e.Record.GetString("document"))
				if err != nil {
					return err
				}
				e.Record.Set("book", inv.GetString("book"))
			}
			return e.Next()
		},
	})
}

// seedOnePostedInvoice posts one invoice in bookID through the posting code,
// so the journal, balance, receivable and audit rows it writes land in that
// book. The top-level rows name the book; the scope hook files the rest.
// Posting picks the first receivable account in chart order across the whole
// install (phase 2 makes it per book), so each book gets its own, numbered
// below every earlier one, and the invoice in this book posts to this book's
// receivable account.
func seedOnePostedInvoice(t *testing.T, app core.App, bookID string) *core.Record {
	t.Helper()
	before, err := app.CountRecords("books_accounts", dbx.HashExp{"type": "accounts_receivable"})
	if err != nil {
		t.Fatalf("count receivable accounts: %v", err)
	}
	// The Go guards still check names and codes across the install (phase 2
	// makes them per book), so each book's rows get names of their own.
	n := strconv.Itoa(int(before) + 1)
	saveRecord(t, app, "books_accounts", map[string]any{
		"book": bookID, "name": "Receivables " + n, "number": strconv.Itoa(1100 - int(before)),
		"type": "accounts_receivable", "detail_type": "accounts_receivable", "currency": "USD",
	})
	income := saveRecord(t, app, "books_accounts", map[string]any{
		"book": bookID, "name": "Service Sales " + n, "type": "income", "detail_type": "service_income", "currency": "USD",
	})
	customer := saveRecord(t, app, "books_customers", map[string]any{"book": bookID, "display_name": "Harborview Dental " + n})
	product := saveRecord(t, app, "books_products", map[string]any{
		"book": bookID, "type": "service", "name": "Monthly bookkeeping " + n, "income_account": income.Id,
	})
	inv, err := newInvoice(app, customer, nil)
	if err != nil {
		t.Fatalf("save a draft invoice: %v", err)
	}
	mkInvoiceLine(t, app, inv, 0, item(product, 1, 10000, false))
	return mustPostInvoice(t, app, inv.Id, mkUser(t, app, "owner").Id)
}

func TestBookAccess_LevelPerBook(t *testing.T) {
	cases := []struct {
		name         string
		role         string
		core         string // org_pkg_access override; "" = none set
		booksAdmin   bool
		defaultLevel string
		member       string // books_book_members role; "" = no row
		want         Level
	}{
		{"owner in a private book", "owner", "", false, "none", "", LevelAdmin},
		{"books admin in a private book", "member", "", true, "none", "", LevelAdmin},
		{"member, open book", "member", "", false, "bookkeeper", "", LevelBookkeeper},
		{"member, private book", "member", "", false, "none", "", LevelNone},
		{"member, private book, read_only row", "member", "", false, "none", "read_only", LevelReadOnly},
		{"member, read-only book, admin row", "member", "", false, "read_only", "admin", LevelAdmin},
		{"core readonly, admin row, capped", "member", "readonly", false, "none", "admin", LevelReadOnly},
		{"core readonly, private book, no row", "member", "readonly", false, "none", "", LevelNone},
		{"core none, admin row", "member", "none", false, "bookkeeper", "admin", LevelNone},
		{"guest, open book, no core grant", "guest", "", false, "bookkeeper", "", LevelNone},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			app := newBooksApp(t)
			user := mkUser(t, app, tc.role)
			if tc.core != "" {
				setPkgAccess(t, app, user, tc.core)
			}
			if tc.booksAdmin {
				makeBooksAdmin(t, app, user)
			}
			book := mkBook(t, app, "Second", "second", tc.defaultLevel)
			if tc.member != "" {
				addMember(t, app, book.Id, user, tc.member)
			}
			if got := levelIn(t, app, user, book.Id); got != tc.want {
				t.Fatalf("level = %q, want %q", got, tc.want)
			}
		})
	}
}

// A member of book A only sees none of book B's rows, in a base collection or
// in a view built over one.
func TestBookAccess_RowsAndViewsStayInTheirBook(t *testing.T) {
	collections := []string{"books_customers", "books_party_balances", "books_invoice_due_totals", "books_audit_log"}
	for _, name := range collections {
		t.Run(name, func(t *testing.T) {
			app := newBooksApp(t)
			fileInvoiceEntriesInTheirBook(app)
			registerLedger(app)
			registerSalesDocGuards(app, invoiceKind)
			bindInvoiceHost(t, app)
			a := defaultBookID(t, app)
			b := mkBookWithSettings(t, app, "Second", "second", "none")
			user := mkUser(t, app, "member")
			// A post that touches income makes the install's one retained
			// earnings account when there is none, a row with no link to pick
			// its book by (phase 2 makes it per book). Give it one up front.
			saveRecord(t, app, "books_accounts", map[string]any{
				"book": a, "name": "Retained earnings", "type": "equity",
				"detail_type": detailRetainedEarnings, "currency": "USD",
			})
			for _, book := range []string{a, b.Id} {
				inv := seedOnePostedInvoice(t, app, book)
				// A test app binds none of core's audit hooks, so the row a
				// request would leave is written as they write it.
				mkAuditRow(t, app, auditRowInput{
					action: "created", resourceType: "books_invoices", resourceID: inv.Id, label: "Invoice",
				})
			}
			// The view or collection does hold book B rows, so the empty list
			// below is the rule's doing.
			inB, err := app.CountRecords(name, dbx.HashExp{"book": b.Id})
			if err != nil || inB == 0 {
				t.Fatalf("%s holds %d rows in book B (err %v), want some", name, inB, err)
			}
			apiReq{
				method:  http.MethodGet,
				url:     "/api/collections/" + name + "/records?filter=" + urlQuery("book='"+b.Id+"'"),
				token:   tokenFor(t, user),
				want:    http.StatusOK,
				content: []string{`"totalItems":0`},
			}.run(t, app)
		})
	}
}

// Review focus 3: the same refusal over REST, where the rule pins book.
func TestBookScope_RestUpdateCannotMoveARow(t *testing.T) {
	app := newBooksApp(t)
	users := newLevelUsers(t, app)
	b := mkBook(t, app, "Second", "second", "bookkeeper")
	c := saveRecord(t, app, "books_customers", map[string]any{
		"book": defaultBookID(t, app), "display_name": "Mover", "code": "MOVER",
	})
	apiReq{
		method: http.MethodPatch,
		url:    "/api/collections/books_customers/records/" + c.Id,
		token:  tokenFor(t, users.admin),
		body:   `{"book":"` + b.Id + `"}`,
		want:   http.StatusNotFound,
	}.run(t, app)
}

// The REST create path fills book before the create rule reads it.
func TestBookScope_RestCreateWithNoBookPassesTheRule(t *testing.T) {
	app := newBooksApp(t)
	users := newLevelUsers(t, app)
	apiReq{
		method:  http.MethodPost,
		url:     "/api/collections/books_customers/records",
		token:   tokenFor(t, users.bookkeeper),
		body:    `{"display_name":"Via REST","code":"VIAREST"}`,
		want:    http.StatusOK,
		content: []string{`"book":"` + defaultBookID(t, app) + `"`},
	}.run(t, app)
}

func TestBookAccess_EveryMeRuleChecksTheBook(t *testing.T) {
	app := newBooksApp(t)
	for _, name := range bookScopedCollections {
		c, err := app.FindCollectionByNameOrId(name)
		if err != nil {
			t.Fatalf("find %s: %v", name, err)
		}
		for _, rule := range []*string{c.ListRule, c.ViewRule, c.CreateRule, c.UpdateRule, c.DeleteRule} {
			if rule == nil || !strings.Contains(*rule, "books_access:me.user") {
				continue
			}
			if !strings.Contains(*rule, "books_access:me.book ?= book") {
				t.Errorf("%s: rule reads books_access without the book: %s", name, *rule)
			}
		}
		if c.UpdateRule != nil && !strings.Contains(*c.UpdateRule, "@request.body.book:isset = false") {
			t.Errorf("%s: update rule lets a row move to another book", name)
		}
	}
}
