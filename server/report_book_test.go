package books

import (
	"context"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"sync/atomic"
	"testing"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/dbx"

	"tinycld.org/core/reports"
)

// debitTotal sums the debit of every journal line the reader may list.
const debitTotal = `{"version":4,"source":"books.journal_lines",
	"columns":[{"id":"debit","path":[{"field":"debit"}],"aggregate":"sum"}]}`

// debitThisFiscalYear is debitTotal over the fiscal year to date, so a run
// resolves its period from the book's fiscal start month.
const debitThisFiscalYear = `{"version":4,"source":"books.journal_lines",
	"params":[{"id":"period","type":"dateRange","default":{"preset":"thisFiscalYearToDate"}}],
	"columns":[{"id":"debit","path":[{"field":"debit"}],"aggregate":"sum"}]}`

var simpleEntrySeq atomic.Uint64

// postSimpleEntry posts one balanced journal entry of amount in the book,
// with its own two accounts. The Go guards still check account names across
// the install, so each entry's accounts get names of their own.
func postSimpleEntry(t *testing.T, app core.App, book string, amount int) {
	t.Helper()
	n := strconv.FormatUint(simpleEntrySeq.Add(1), 10)
	cash := saveRecord(t, app, "books_accounts", map[string]any{
		"book": book, "name": "Cash " + n, "type": "bank", "detail_type": "checking", "currency": "USD",
	})
	income := saveRecord(t, app, "books_accounts", map[string]any{
		"book": book, "name": "Sales " + n, "type": "income", "detail_type": "service_income", "currency": "USD",
	})
	entry := saveRecord(t, app, "books_journal_entries", map[string]any{
		"book": book, "date": "2026-11-02", "status": "draft", "doc_type": "journal", "origin": "manual", "currency": "USD",
	})
	for i, l := range []ln{{cash, amount, 0}, {income, 0, amount}} {
		saveRecord(t, app, "books_journal_lines", map[string]any{
			"book": book, "entry": entry.Id, "account": l.account.Id, "debit": l.debit, "credit": l.credit,
			"position": i, "currency": "USD",
		})
	}
	mustPost(t, app, entry.Id, mkUser(t, app, "owner").Id)
}

// runReport runs raw as reader with the request's query string, on a fixed
// day so a period preset resolves the same on any date.
func runReport(app core.App, reader *core.Record, query map[string]string, raw string) (*reports.Result, error) {
	spec, info, err := reports.Load([]byte(raw))
	if err != nil {
		return nil, err
	}
	return reports.Run(context.Background(), app, reports.Request{
		Spec: spec, Loaded: info, Auth: reader, Query: query,
		Options: reports.Options{Today: "2026-12-06"},
	})
}

// runTrialBalanceTotal is the debit total of every posted line the reader
// reads in the run, the figure a trial balance's Debit column totals.
func runTrialBalanceTotal(t *testing.T, app core.App, reader *core.Record, query map[string]string) int {
	t.Helper()
	res, err := runReport(app, reader, query, debitTotal)
	if err != nil {
		t.Fatalf("run: %v", err)
	}
	_, total := splitRows(t, res)
	if total == nil {
		t.Fatalf("run gave no total row")
	}
	return cellInt(t, total.Cells["debit"])
}

func cellInt(t *testing.T, v any) int {
	t.Helper()
	switch n := v.(type) {
	case nil:
		return 0
	case int:
		return n
	case int64:
		return int(n)
	case float64:
		return int(n)
	}
	t.Fatalf("cell %v (%T) is not a number", v, v)
	return 0
}

// twoBookReader is a bookkeeper of the default book and of a second book, with
// one posted entry in each.
func twoBookReader(t *testing.T) (app core.App, reader *core.Record, a, b string) {
	t.Helper()
	ta := newBooksApp(t)
	registerLedger(ta)
	registerBooksSources(t)
	a = defaultBookID(t, ta)
	b = mkBookWithSettings(t, ta, "Second", "second", "none").Id
	// A post that touches income makes the install's one retained earnings
	// account when there is none, a row with no link to pick its book by
	// while there are two books. Give it one up front.
	saveRecord(t, ta, "books_accounts", map[string]any{
		"book": a, "name": "Retained earnings", "type": "equity",
		"detail_type": detailRetainedEarnings, "currency": "USD",
	})
	reader = mkUser(t, ta, "member")
	addMember(t, ta, a, reader, "bookkeeper")
	addMember(t, ta, b, reader, "bookkeeper")
	postSimpleEntry(t, ta, a, 1000)
	postSimpleEntry(t, ta, b, 7000)
	return ta, reader, a, b
}

func requireAdmitError(t *testing.T, err error, status int, message string) {
	t.Helper()
	var refused *reports.AdmitError
	if !errors.As(err, &refused) {
		t.Fatalf("err = %v, want an AdmitError", err)
	}
	if refused.Status != status || refused.Message != message {
		t.Fatalf("refusal = %d %q, want %d %q", refused.Status, refused.Message, status, message)
	}
}

// Review focus (R3): the reader can read both books, so only a term that holds
// the row to the query book keeps book B's lines out of a run on book A.
func TestReportBook_AQueryBookReadsOnlyThatBook(t *testing.T) {
	app, user, a, b := twoBookReader(t)
	if got := runTrialBalanceTotal(t, app, user, map[string]string{"book": a}); got != 1000 {
		t.Fatalf("book A total = %d, want 1000", got)
	}
	if got := runTrialBalanceTotal(t, app, user, map[string]string{"book": b}); got != 7000 {
		t.Fatalf("book B total = %d, want 7000", got)
	}
}

func TestReportBook_NoBookWithTwoReadableBooksIsRefused(t *testing.T) {
	app, user, _, _ := twoBookReader(t)
	_, err := runReport(app, user, nil, debitTotal)
	requireAdmitError(t, err, http.StatusBadRequest, "Choose a book.")
}

func TestReportBook_NoBookWithOneReadableBookReadsIt(t *testing.T) {
	app := newBooksApp(t)
	registerLedger(app)
	registerBooksSources(t)
	user := mkUser(t, app, "member")
	postSimpleEntry(t, app, defaultBookID(t, app), 2500)
	if got := runTrialBalanceTotal(t, app, user, nil); got != 2500 {
		t.Fatalf("total = %d, want 2500", got)
	}
}

func TestReportBook_AnUnreadableBookIsRefused(t *testing.T) {
	app := newBooksApp(t)
	registerLedger(app)
	registerBooksSources(t)
	b := mkBook(t, app, "Second", "second", "none").Id
	user := mkUser(t, app, "member")
	addMember(t, app, defaultBookID(t, app), user, "bookkeeper")
	_, err := runReport(app, user, map[string]string{"book": b}, debitTotal)
	requireAdmitError(t, err, http.StatusForbidden, "You cannot read this book.")
}

func TestReportBook_HeadingFiscalYearAndCurrencyComeFromTheQueryBook(t *testing.T) {
	app, user, a, b := twoBookReader(t)
	if err := setFields(t, app, "books_settings", settingsOf(t, app, a).Id, map[string]any{
		"business_name": "Alpha", "fiscal_year_start_month": 1,
	}); err != nil {
		t.Fatalf("save book A settings: %v", err)
	}
	// The settings guard refuses a change of the currency, so it is written
	// past the hooks, as a book made with EUR would hold it.
	if _, err := app.DB().Update("books_settings", dbx.Params{
		"business_name": "Beta", "fiscal_year_start_month": 7, "currency": "EUR",
	}, dbx.HashExp{"book": b}).Execute(); err != nil {
		t.Fatalf("save book B settings: %v", err)
	}

	cases := []struct {
		book, heading, from, currency string
	}{
		{a, "Alpha", "2026-01-01", "USD"},
		{b, "Beta", "2026-07-01", "EUR"},
	}
	for _, tc := range cases {
		query := map[string]string{"book": tc.book}
		res, err := runReport(app, user, query, debitThisFiscalYear)
		if err != nil {
			t.Fatalf("run on %s: %v", tc.heading, err)
		}
		if res.Heading != tc.heading {
			t.Errorf("heading = %q, want %q", res.Heading, tc.heading)
		}
		if len(res.Params) != 1 || res.Params[0].From != tc.from {
			t.Errorf("%s period = %+v, want it to start %s", tc.heading, res.Params, tc.from)
		}
		info := readerInfo(user)
		info.Query = query
		if got := booksCurrency(app, info); got != tc.currency {
			t.Errorf("%s currency = %q, want %q", tc.heading, got, tc.currency)
		}
	}
}

// queryBookTerm is the term 2100000058 adds to every per-book read rule.
const queryBookTerm = `(@request.query.book = "" || @collection.books_access:me.book ?= @request.query.book)`

func TestRules_EveryPerBookListRuleReadsTheQueryBook(t *testing.T) {
	app := newBooksApp(t)
	cols, err := app.FindAllCollections()
	if err != nil {
		t.Fatal(err)
	}
	orgWide := map[string]bool{"books_admins": true, "books_books": true, "books_book_members": true, "books_access": true}
	checked := 0
	for _, col := range cols {
		if !strings.HasPrefix(col.Name, "books_") || orgWide[col.Name] || col.Fields.GetByName("book") == nil {
			continue
		}
		for key, rule := range map[string]*string{"list": col.ListRule, "view": col.ViewRule} {
			if rule == nil || !strings.Contains(*rule, "@collection.books_access:me.") {
				continue
			}
			checked++
			if !strings.HasSuffix(*rule, " && "+queryBookTerm) {
				t.Errorf("%s %s rule does not end with the query-book term: %s", col.Name, key, *rule)
			}
		}
	}
	if checked == 0 {
		t.Fatal("no per-book rule was checked")
	}
}
