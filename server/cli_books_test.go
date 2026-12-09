package books

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"slices"
	"strings"
	"testing"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tests"

	"tinycld.org/core/oauth"
	"tinycld.org/core/reports"
)

// The CLI half is cli/book_api_test.go, against a fake. These run the same requests
// against the migrated collections and rules with two books.

// cliOrgWideCollections are orgWideCollections of cli/book_api.go: the
// collections the CLI reads across books, with no book clause. This module
// cannot import the CLI, so the two names are a copy.
var cliOrgWideCollections = map[string]bool{"books_books": true, "reports": true}

// cliBooksEnv is a server wired as production wires it, with two books: A, the
// book of the migrations, and B, which only its members read. The
// bookkeeper is a member of both, and token is that person's access token with
// the scopes of every CLI command.
type cliBooksEnv struct {
	app        *tests.TestApp
	mux        http.Handler
	a, b       string
	bookkeeper *core.Record
	token      string
}

func newCLIBooksEnv(t *testing.T) *cliBooksEnv {
	t.Helper()
	reports.ResetForTesting()
	t.Cleanup(reports.ResetForTesting)
	app, pb := newRegisteredApp(t)
	oauth.Register(pb)
	reports.Register(app)
	enableBatch(t, app)
	mkUser(t, app, "owner")
	bookkeeper := newLevelUsers(t, app).bookkeeper
	b := mkBook(t, app, "Second", "second", "none").Id
	addMember(t, app, b, bookkeeper, "bookkeeper")
	return &cliBooksEnv{
		app: app, mux: newRestClient(t, app).mux, a: defaultBookID(t, app), b: b, bookkeeper: bookkeeper,
		token: "Bearer " + oauthToken(t, app, bookkeeper, scopeRead, scopeWrite, oauth.ScopeReports),
	}
}

// call sends one JSON request with the bookkeeper's token.
func (env *cliBooksEnv) call(t testing.TB, method, target, body string) apiAnswer {
	t.Helper()
	req := httptest.NewRequest(method, target, strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", env.token)
	rec := httptest.NewRecorder()
	env.mux.ServeHTTP(rec, req)
	return apiAnswer{status: rec.Code, body: rec.Body.String()}
}

// account saves an account in the book.
func (env *cliBooksEnv) account(t testing.TB, book, name, accountType, detailType string) *core.Record {
	t.Helper()
	return saveRecord(t, env.app, "books_accounts", map[string]any{
		"book": book, "name": name, "type": accountType, "detail_type": detailType, "currency": "USD",
	})
}

// field is one field of each item of a list answer, in order.
func (a apiAnswer) field(t testing.TB, name string) []string {
	t.Helper()
	var out []string
	for _, item := range a.items(t) {
		out = append(out, fmt.Sprint(item[name]))
	}
	return out
}

// A token of a member of two books lists the two in books_books, and a slug filter finds one.
func TestCLIBooks_ATokenListsItsReadableBooks(t *testing.T) {
	env := newCLIBooksEnv(t)
	// The query of readableBooks (cli/book.go): every book, oldest first.
	query := url.Values{"page": {"1"}, "perPage": {"200"}, "skipTotal": {"1"}, "sort": {"created,id"}}
	listed := env.call(t, http.MethodGet, collectionURL("books_books")+"?"+query.Encode(), "")
	listed.requireStatus(t, http.StatusOK)
	if got := listed.field(t, "id"); !slices.Equal(got, []string{env.a, env.b}) {
		t.Errorf("books = %v, want %v: %s", got, []string{env.a, env.b}, listed.body)
	}
	query.Set("filter", `slug = "second"`)
	found := env.call(t, http.MethodGet, collectionURL("books_books")+"?"+query.Encode(), "")
	found.requireStatus(t, http.StatusOK)
	if got := found.field(t, "id"); !slices.Equal(got, []string{env.b}) {
		t.Errorf("books with slug second = %v, want [%s]: %s", got, env.b, found.body)
	}
}

// A list with `book = A` returns A's rows only, though the token reads B too.
func TestCLIBooks_AListNamesItsBook(t *testing.T) {
	env := newCLIBooksEnv(t)
	inA := env.account(t, env.a, "Cash of A", "bank", "checking")
	inB := env.account(t, env.b, "Cash of B", "bank", "checking")
	// `accounts list` as the CLI sends it (cli/testdata/list-filters.json).
	list := listFilterCaseNamed(t, "accounts-default")
	for _, c := range []struct {
		book      string
		want, not *core.Record
	}{
		{book: env.a, want: inA, not: inB},
		{book: env.b, want: inB, not: inA},
	} {
		listed := env.call(t, http.MethodGet, collectionURL("books_accounts")+"?"+list.query(c.book), "")
		listed.requireStatus(t, http.StatusOK)
		ids := listed.field(t, "id")
		if !slices.Contains(ids, c.want.Id) || slices.Contains(ids, c.not.Id) {
			t.Errorf("accounts of book %s = %v, want %s and not %s", c.book, ids, c.want.Id, c.not.Id)
		}
		for _, book := range listed.field(t, "book") {
			if book != c.book {
				t.Errorf("the list of book %s has a row of book %s: %s", c.book, book, listed.body)
			}
		}
	}
}

// A batch that creates a journal entry and its lines, each with book B, is stored in B.
// The same batch with no book on its creates is refused with "Choose a book." —
// the reason the CLI puts the book on every create.
func TestCLIBooks_ABatchCreatesInTheNamedBook(t *testing.T) {
	env := newCLIBooksEnv(t)
	checking := env.account(t, env.b, "Checking of B", "bank", "checking")
	revenue := env.account(t, env.b, "Sales of B", "income", "service_income")
	const entries, lines = "books_journal_entries", "books_journal_lines"
	// `journal-entries add --post` (cli/document_add_test.go).
	ops := func(id string) []string {
		return []string{
			cliOp("POST", entries, "", fmt.Sprintf(`{"date":"2026-07-15","doc_type":"journal","id":%q,"memo":"Owner investment","origin":"manual","status":"draft"}`, id)),
			journalLine(id, checking, "debit", 50000, 0),
			journalLine(id, revenue, "credit", 50000, 1),
			cliOp("PATCH", entries, id, `{"revision":1,"status":"posted"}`),
		}
	}
	stored := env.call(t, http.MethodPost, "/api/batch", batchBody(opsInBook(t, env.b, ops("clibookentry001")...)...))
	stored.requireStatus(t, http.StatusOK)
	entry := reload(t, env.app, entries, "clibookentry001")
	if entry.GetString("book") != env.b || entry.GetString("status") != "posted" {
		t.Errorf("entry book/status = %s/%s, want %s/posted", entry.GetString("book"), entry.GetString("status"), env.b)
	}
	saved := mustLines(t, env.app, entry.Id)
	if len(saved) != 2 {
		t.Fatalf("the entry has %d lines, want 2", len(saved))
	}
	for _, line := range saved {
		if line.GetString("book") != env.b {
			t.Errorf("line %s is in book %s, want %s", line.Id, line.GetString("book"), env.b)
		}
	}

	refused := env.call(t, http.MethodPost, "/api/batch", batchBody(ops("clibookentry002")...))
	refused.requireRefusal(t, msgChooseBook)
	if _, err := env.app.FindRecordById(entries, "clibookentry002"); err == nil {
		t.Errorf("the refused batch stored its entry")
	}
	requireNoDrift(t, env.app)
}

// A banking upload (multipart create) with book B is filed in B.
func TestCLIBooks_AnUploadCreatesInTheNamedBook(t *testing.T) {
	env := newCLIBooksEnv(t)
	checking := env.account(t, env.b, "Checking of B", "bank", "checking")
	connection := saveRecord(t, env.app, "books_bank_connections", map[string]any{"book": env.b, "account": checking.Id})
	const fileID = "clibookbankfile"
	// The fields of `banking upload` (cli/banking_upload.go), sorted as the
	// client writes them.
	uploaded := postBankFile(t, env.mux, env.token,
		[][2]string{{"book", env.b}, {"connection", connection.Id}, {"id", fileID}}, "sept-2026.csv", bankCSV)
	uploaded.requireStatus(t, http.StatusOK)
	if got := uploaded.json(t); got["book"] != env.b || got["status"] != "uploaded" {
		t.Errorf("uploaded file = %s", uploaded.body)
	}
	if got := reload(t, env.app, "books_bank_files", fileID).GetString("book"); got != env.b {
		t.Errorf("the file is in book %s, want %s", got, env.b)
	}
}

// POST /api/reports/run?book=B runs over B's rows only (a CLI-shaped body).
func TestCLIBooks_AReportRunNamesItsBook(t *testing.T) {
	env := newCLIBooksEnv(t)
	postSimpleEntry(t, env.app, env.a, 100)
	postSimpleEntry(t, env.app, env.b, 250)
	col, err := env.app.FindCollectionByNameOrId("reports")
	if err != nil {
		t.Fatal(err)
	}
	saved := core.NewRecord(col)
	saved.Set("owner", env.bookkeeper.Id)
	saved.Set("title", "Debit total")
	// The server sets source on a create through the API; a direct save does not.
	saved.Set("source", "books.journal_lines")
	saved.Set("spec", debitTotal)
	if err := env.app.Save(saved); err != nil {
		t.Fatalf("save the report: %v", err)
	}
	// The body of `reports run <id>` (cli/reports_run.go).
	body := `{"reportId":"` + saved.Id + `"}`
	for _, c := range []struct {
		book string
		want int
	}{{env.a, 100}, {env.b, 250}} {
		ran := env.call(t, http.MethodPost, bookRoute("/api/reports/run", c.book), body)
		ran.requireStatus(t, http.StatusOK)
		if got := reportDebitTotal(t, ran); got != c.want {
			t.Errorf("the run of book %s totals %d, want %d", c.book, got, c.want)
		}
	}
	// With no book, the server cannot choose one of the two.
	none := env.call(t, http.MethodPost, "/api/reports/run", body)
	none.requireStatus(t, http.StatusBadRequest)
	if !strings.Contains(none.body, msgChooseBook) {
		t.Errorf("the run with no book answered: %s", none.body)
	}
}

// reportDebitTotal is the debit cell of the Total row of a run's answer.
func reportDebitTotal(t testing.TB, a apiAnswer) int {
	t.Helper()
	var res struct {
		Rows []struct {
			Kind  string         `json:"kind"`
			Cells map[string]any `json:"cells"`
		} `json:"rows"`
	}
	if err := json.Unmarshal([]byte(a.body), &res); err != nil {
		t.Fatalf("the run answer is not JSON: %v; %s", err, a.body)
	}
	for _, row := range res.Rows {
		if row.Kind == reports.KindTotal {
			total, ok := row.Cells["debit"].(float64)
			if !ok {
				t.Fatalf("the Total row has no debit number: %s", a.body)
			}
			return int(total)
		}
	}
	t.Fatalf("the run has no Total row: %s", a.body)
	return 0
}

// Every collection the CLI reads per book (cli/resources.json, cli/documents.json, and the
// Go-built lists of TestCLIResources_ServerAcceptsEveryListQuery's collectionOf) has a
// `book` field, so the CLI's `book = …` clause is valid on each.
func TestCLIBooks_EveryPerBookCollectionHasABook(t *testing.T) {
	app := newBooksApp(t)
	collections := map[string]bool{}
	for _, name := range cliListCollections(t) {
		collections[name] = true
	}
	// The line tables a document's show and edit read (withLines of cli/document_read.go).
	for _, name := range cliCollections(t) {
		collections[name] = true
	}
	for name := range collections {
		if cliOrgWideCollections[name] {
			continue
		}
		col, err := app.FindCollectionByNameOrId(name)
		if err != nil {
			t.Errorf("%s: %v", name, err)
			continue
		}
		if col.Fields.GetByName(bookField) == nil {
			t.Errorf("%s has no book field: the CLI's book clause is not valid on it", name)
		}
	}
}
