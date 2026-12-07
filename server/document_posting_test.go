package books

import (
	"errors"
	"fmt"
	"net/http"
	"sort"
	"strings"
	"testing"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tests"
	"github.com/pocketbase/dbx"
)

// A document's journal entry (origin document) is created, posted and voided
// only by its document's Go hooks. Over REST a person cannot create one, change
// its status, or reverse or replace it; a Go postDocument does all three.

// documentEnv is an invoice env with an A/R account and one entry that a Go
// postDocument posted for a draft invoice: invoice 1001, A/R debit and income
// credit of 45000, both naming the customer.
type documentEnv struct {
	*invoiceEnv
	receivable *core.Record
	invoice    *core.Record
	entry      *core.Record
}

func newDocumentEnv(t *testing.T) *documentEnv {
	t.Helper()
	ie := newInvoiceEnv(t)
	de := &documentEnv{
		invoiceEnv: ie,
		receivable: mkNumberedAccount(t, ie.app, "Receivables", "1200", "accounts_receivable", "accounts_receivable"),
		invoice:    ie.mkInvoice(t, nil),
	}
	entry, err := postDocument(ie.app, de.post(de.invoice.Id, "", 45000))
	if err != nil {
		t.Fatalf("postDocument: %v", err)
	}
	de.entry = entry
	return de
}

func (de *documentEnv) post(documentID, replaces string, amount int64) documentPost {
	return documentPost{
		DocType:    docTypeInvoice,
		DocumentID: documentID,
		Date:       "2026-11-04",
		Memo:       "Posted from Go",
		Actor:      de.users.bookkeeper.Id,
		Customer:   de.customer.Id,
		Replaces:   replaces,
		Lines: []postingLine{
			{Account: de.receivable.Id, Debit: amount},
			{Account: de.revenue.Id, Credit: amount},
		},
	}
}

func mkSuperuser(t testing.TB, app core.App) *core.Record {
	t.Helper()
	col, err := app.FindCollectionByNameOrId(core.CollectionNameSuperusers)
	if err != nil {
		t.Fatalf("find superusers: %v", err)
	}
	su := core.NewRecord(col)
	su.SetEmail("root@books.test")
	su.SetPassword("Superuser1234!")
	if err := app.Save(su); err != nil {
		t.Fatalf("save superuser: %v", err)
	}
	return su
}

func messageContent(msg string) []string {
	return []string{fmt.Sprintf(`"message":%q`, msg)}
}

// A Go postDocument creates the entry with origin document, posts it, and
// replaces a document entry with a correction; a Go void of it passes too.
func TestPostDocument_GoPassesTheDocumentGuards(t *testing.T) {
	de := newDocumentEnv(t)
	e := reload(t, de.app, "books_journal_entries", de.entry.Id)
	if got, want := [5]string{e.GetString("status"), e.GetString("doc_type"), e.GetString("origin"), e.GetString("document"), e.GetString("number")},
		[5]string{statusPosted, "invoice", "document", de.invoice.Id, "1001"}; got != want {
		t.Errorf("entry status/doc_type/origin/document/number = %v, want %v", got, want)
	}
	if e.GetString("posted_by") != de.users.bookkeeper.Id || e.GetString("created_by") != de.users.bookkeeper.Id {
		t.Errorf("entry posted_by %q created_by %q, want the actor", e.GetString("posted_by"), e.GetString("created_by"))
	}
	want := []entryLine{
		{account: de.receivable.Id, debit: 45000, customer: de.customer.Id},
		{account: de.revenue.Id, credit: 45000, customer: de.customer.Id},
	}
	if got := entryLinesOf(t, de.app, e.Id); fmt.Sprint(got) != fmt.Sprint(want) {
		t.Errorf("entry lines = %v, want %v", got, want)
	}

	second := de.mkInvoice(t, nil)
	corrected, err := postDocument(de.app, de.post(second.Id, de.entry.Id, 50000))
	if err != nil {
		t.Fatalf("postDocument of a correction: %v", err)
	}
	if corrected.GetString("number") != "1001" || corrected.GetString("replaces") != de.entry.Id || corrected.GetString("status") != statusPosted {
		t.Errorf("correction number %q replaces %q status %q, want 1001, the first entry, posted",
			corrected.GetString("number"), corrected.GetString("replaces"), corrected.GetString("status"))
	}
	if s := reload(t, de.app, "books_journal_entries", de.entry.Id).GetString("status"); s != statusVoid {
		t.Errorf("the replaced entry's status %q, want void", s)
	}

	if err := setStatus(de.app, corrected.Id, statusVoid, de.users.bookkeeper.Id); err != nil {
		t.Fatalf("a Go void of a document entry was refused: %v", err)
	}
	requireNoDrift(t, de.app)
}

// A posting line may carry its own memo and its own party (a deposit's other
// funds lines do); a line that sets none keeps the post's party and no memo.
func TestPostDocument_LineMemoAndParty(t *testing.T) {
	de := newDocumentEnv(t)
	vendor := mkVendor(t, de.app, "Pacific Power")
	p := de.post(de.mkInvoice(t, nil).Id, "", 0)
	p.Lines = []postingLine{
		{Account: de.receivable.Id, Debit: 30000},
		{Account: de.revenue.Id, Credit: 20000, Memo: "October interest"},
		{Account: de.revenue.Id, Credit: 10000, Memo: "Monthly fee", Customer: "", Vendor: vendor.Id},
	}
	entry, err := postDocument(de.app, p)
	if err != nil {
		t.Fatalf("postDocument: %v", err)
	}
	var got []string
	for _, l := range linesOf(t, de.app, entry.Id) {
		got = append(got, fmt.Sprintf("%d %s dr %d cr %d memo %q customer %q vendor %q", l.GetInt("position"), l.GetString("account"),
			l.GetInt("debit"), l.GetInt("credit"), l.GetString("memo"), l.GetString("customer"), l.GetString("vendor")))
	}
	sort.Strings(got)
	want := []string{
		fmt.Sprintf("0 %s dr 30000 cr 0 memo \"\" customer %q vendor \"\"", de.receivable.Id, de.customer.Id),
		fmt.Sprintf("1 %s dr 0 cr 20000 memo \"October interest\" customer %q vendor \"\"", de.revenue.Id, de.customer.Id),
		fmt.Sprintf("2 %s dr 0 cr 10000 memo \"Monthly fee\" customer \"\" vendor %q", de.revenue.Id, vendor.Id),
	}
	if strings.Join(got, "\n") != strings.Join(want, "\n") {
		t.Errorf("entry lines =\n%s\nwant\n%s", strings.Join(got, "\n"), strings.Join(want, "\n"))
	}
	requireNoDrift(t, de.app)
}

// Each subtest has its own app: apiReq allows one call per app.
func TestDocumentEntry_RESTGuards(t *testing.T) {
	// A superuser's request skips the collection's createRule (which refuses the
	// body for anyone else) but still runs the request hook, so only the hook's
	// own refusal can stop it.
	t.Run("creating an entry with origin document is refused", func(t *testing.T) {
		de := newDocumentEnv(t)
		apiReq{
			method: http.MethodPost, url: "/api/collections/books_journal_entries/records",
			token: tokenFor(t, mkSuperuser(t, de.app)),
			body: fmt.Sprintf(`{"date":"2026-11-05","status":"draft","doc_type":"invoice","origin":"document","document":%q}`,
				de.invoice.Id),
			want: http.StatusBadRequest,
			// The text ends with a period already, so PocketBase adds none.
			content: messageContent(msgDocumentEntryByBooks),
			after: func(t testing.TB, app *tests.TestApp) {
				if n, _ := app.CountRecords("books_journal_entries", dbx.HashExp{"origin": "document"}); n != 1 {
					t.Errorf("%d document entries, want only the Go-posted one", n)
				}
			},
		}.run(t, de.app)
	})

	t.Run("voiding a document entry is refused", func(t *testing.T) {
		de := newDocumentEnv(t)
		apiReq{
			method: http.MethodPatch, url: "/api/collections/books_journal_entries/records/" + de.entry.Id,
			token: tokenFor(t, de.users.bookkeeper), body: `{"status":"void"}`,
			want:    http.StatusBadRequest,
			content: messageContent("Invoice 1001 is posted and voided from its invoice."),
			after: func(t testing.TB, app *tests.TestApp) {
				if s := reload(t, app, "books_journal_entries", de.entry.Id).GetString("status"); s != statusPosted {
					t.Errorf("the document entry's status %q after the refusal, want posted", s)
				}
				if rev, err := postedReversalOf(app, de.entry.Id); err != nil || rev != nil {
					t.Errorf("a reversal of the document entry exists (%v, err %v), want none", rev, err)
				}
			},
		}.run(t, de.app)
	})

	for name, body := range map[string]string{
		"a reversal draft naming a document entry is refused":   `{"date":"2026-11-05","status":"draft","doc_type":"journal","origin":"reversal","reverses":%q}`,
		"a correction draft naming a document entry is refused": `{"date":"2026-11-05","status":"draft","doc_type":"journal","origin":"manual","replaces":%q}`,
	} {
		t.Run(name, func(t *testing.T) {
			de := newDocumentEnv(t)
			before, _ := de.app.CountRecords("books_journal_entries")
			apiReq{
				method: http.MethodPost, url: "/api/collections/books_journal_entries/records",
				token: tokenFor(t, de.users.bookkeeper), body: fmt.Sprintf(body, de.entry.Id),
				want:    http.StatusBadRequest,
				content: messageContent("Invoice 1001 is changed from its invoice: use Edit or Void there."),
				after: func(t testing.TB, app *tests.TestApp) {
					if n, _ := app.CountRecords("books_journal_entries"); n != before {
						t.Errorf("%d entries after the refusal, want %d", n, before)
					}
				},
			}.run(t, de.app)
		})
	}
}

// payablesAccounts lists the chart's Accounts payable accounts.
func payablesAccounts(t testing.TB, app core.App) []*core.Record {
	t.Helper()
	rows, err := app.FindAllRecords("books_accounts", dbx.HashExp{"type": "accounts_payable"})
	if err != nil {
		t.Fatalf("read the Accounts payable accounts: %v", err)
	}
	return rows
}

// ensurePayablesIn runs ensurePayables in a transaction of app and returns the
// account as stored after the commit.
func ensurePayablesIn(t *testing.T, app core.App) *core.Record {
	t.Helper()
	var got *core.Record
	book := defaultBookID(t, app)
	if err := app.RunInTransaction(func(tx core.App) error {
		var err error
		got, err = ensurePayables(tx, book)
		return err
	}); err != nil {
		t.Fatalf("ensurePayables: %v", err)
	}
	if got == nil {
		t.Fatal("ensurePayables returned no account")
	}
	return reload(t, app, "books_accounts", got.Id)
}

// Spec §3.7: a bill credits the first active Accounts payable account in
// chart order (by number, unnumbered last), skipping inactive ones, and
// creates none while one exists.
func TestEnsurePayables_ReturnsTheFirstActiveInChartOrder(t *testing.T) {
	app := newGuardedApp(t)
	later := mkNumberedAccount(t, app, "Trade payables", "2010", "accounts_payable", "accounts_payable")
	first := mkNumberedAccount(t, app, "Accounts payable", "2005", "accounts_payable", "accounts_payable")
	retired := mkNumberedAccount(t, app, "Old payables", "2001", "accounts_payable", "accounts_payable")
	makeAccountInactive(t, app, retired)
	mkAccount(t, app, "Unnumbered payables", "accounts_payable", "accounts_payable")

	got := ensurePayablesIn(t, app)
	if got.Id != first.Id {
		t.Errorf("ensurePayables = %s %q, want 2005 Accounts payable (%s), not 2010 (%s) or the inactive 2001",
			got.GetString("number"), got.GetString("name"), first.Id, later.Id)
	}
	if n := len(payablesAccounts(t, app)); n != 4 {
		t.Errorf("%d Accounts payable accounts after the call, want the 4 that were there", n)
	}
}

// With no active Accounts payable account, ensurePayables creates "Accounts
// payable" (type and detail accounts_payable), numbered 2000 when no account
// holds that number, inside the caller's transaction.
func TestEnsurePayables_CreatesOneWhenTheChartHasNone(t *testing.T) {
	requireCreated := func(t *testing.T, r *core.Record, name, number string) {
		t.Helper()
		if r.GetString("name") != name || r.GetString("type") != "accounts_payable" ||
			r.GetString("detail_type") != "accounts_payable" || r.GetString("number") != number || r.GetBool("inactive") {
			t.Errorf("created account = %q %q %q number %q inactive %v, want %s, accounts_payable, accounts_payable, number %q, active",
				r.GetString("name"), r.GetString("type"), r.GetString("detail_type"), r.GetString("number"), r.GetBool("inactive"), name, number)
		}
	}

	t.Run("numbered 2000 when free", func(t *testing.T) {
		app := newGuardedApp(t)
		requireCreated(t, ensurePayablesIn(t, app), "Accounts payable", "2000")
		if n := len(payablesAccounts(t, app)); n != 1 {
			t.Errorf("%d Accounts payable accounts, want the 1 created", n)
		}
	})

	t.Run("unnumbered when 2000 is taken", func(t *testing.T) {
		app := newGuardedApp(t)
		mkNumberedAccount(t, app, "Accrued wages", "2000", "other_current_liability", "accrued_liabilities")
		requireCreated(t, ensurePayablesIn(t, app), "Accounts payable", "")
	})

	t.Run("an inactive one is skipped and keeps its name", func(t *testing.T) {
		app := newGuardedApp(t)
		old := mkNumberedAccount(t, app, "Accounts payable", "2000", "accounts_payable", "accounts_payable")
		makeAccountInactive(t, app, old)
		got := ensurePayablesIn(t, app)
		if got.Id == old.Id {
			t.Fatal("ensurePayables returned the inactive Accounts payable account")
		}
		requireCreated(t, got, "Accounts payable 2", "")
	})

	t.Run("a rolled-back transaction leaves no account", func(t *testing.T) {
		app := newGuardedApp(t)
		before, err := app.CountRecords("books_accounts")
		if err != nil {
			t.Fatal(err)
		}
		rollback := errors.New("roll back")
		book := defaultBookID(t, app)
		err = app.RunInTransaction(func(tx core.App) error {
			created, err := ensurePayables(tx, book)
			if err != nil {
				return err
			}
			if created == nil || created.Id == "" {
				t.Error("ensurePayables created no account inside the transaction")
			}
			return rollback
		})
		if !errors.Is(err, rollback) {
			t.Fatalf("transaction error = %v, want the rollback", err)
		}
		if after, _ := app.CountRecords("books_accounts"); after != before {
			t.Errorf("%d accounts after the rollback, want %d", after, before)
		}
		if n := len(payablesAccounts(t, app)); n != 0 {
			t.Errorf("%d Accounts payable accounts after the rollback, want 0", n)
		}
	})
}

// undepositedFundsAccounts lists the chart's Undeposited funds accounts.
func undepositedFundsAccounts(t testing.TB, app core.App) []*core.Record {
	t.Helper()
	rows, err := app.FindAllRecords("books_accounts", dbx.HashExp{"detail_type": "undeposited_funds"})
	if err != nil {
		t.Fatalf("read the Undeposited funds accounts: %v", err)
	}
	return rows
}

// Spec §4.3: ensureUndepositedFunds returns the first active Undeposited funds
// account in chart order (by number, unnumbered last), skipping inactive ones,
// and creates none while one exists.
func TestEnsureUndepositedFunds_ReturnsTheFirstActiveInChartOrder(t *testing.T) {
	app := newGuardedApp(t)
	later := mkNumberedAccount(t, app, "Cash to deposit", "1250", "other_current_asset", "undeposited_funds")
	first := mkNumberedAccount(t, app, "Undeposited funds", "1210", "other_current_asset", "undeposited_funds")
	retired := mkNumberedAccount(t, app, "Old undeposited funds", "1205", "other_current_asset", "undeposited_funds")
	makeAccountInactive(t, app, retired)
	mkAccount(t, app, "Unnumbered funds", "other_current_asset", "undeposited_funds")

	var got *core.Record
	book := defaultBookID(t, app)
	err := app.RunInTransaction(func(tx core.App) error {
		var err error
		got, err = ensureUndepositedFunds(tx, book)
		return err
	})
	if err != nil {
		t.Fatalf("ensureUndepositedFunds: %v", err)
	}
	if got == nil || got.Id != first.Id {
		t.Errorf("ensureUndepositedFunds = %v, want 1210 Undeposited funds (%s), not 1250 (%s)", got, first.Id, later.Id)
	}
	if n := len(undepositedFundsAccounts(t, app)); n != 4 {
		t.Errorf("%d Undeposited funds accounts after the call, want the 4 that were there", n)
	}
}

// With no active Undeposited funds account, ensureUndepositedFunds creates
// "Undeposited funds" (other current asset, detail undeposited_funds),
// numbered 1200 when no account holds that number, inside the caller's
// transaction.
func TestEnsureUndepositedFunds_CreatesOneWhenTheChartHasNone(t *testing.T) {
	ensure := func(t *testing.T, app core.App) *core.Record {
		t.Helper()
		var got *core.Record
		book := defaultBookID(t, app)
		if err := app.RunInTransaction(func(tx core.App) error {
			var err error
			got, err = ensureUndepositedFunds(tx, book)
			return err
		}); err != nil {
			t.Fatalf("ensureUndepositedFunds: %v", err)
		}
		if got == nil {
			t.Fatal("ensureUndepositedFunds returned no account")
		}
		return reload(t, app, "books_accounts", got.Id)
	}
	requireCreated := func(t *testing.T, r *core.Record, number string) {
		t.Helper()
		if r.GetString("name") != "Undeposited funds" || r.GetString("type") != "other_current_asset" ||
			r.GetString("detail_type") != "undeposited_funds" || r.GetString("number") != number || r.GetBool("inactive") {
			t.Errorf("created account = %q %q %q number %q inactive %v, want Undeposited funds, other_current_asset, undeposited_funds, number %q, active",
				r.GetString("name"), r.GetString("type"), r.GetString("detail_type"), r.GetString("number"), r.GetBool("inactive"), number)
		}
	}

	t.Run("numbered 1200 when free", func(t *testing.T) {
		app := newGuardedApp(t)
		requireCreated(t, ensure(t, app), "1200")
		if n := len(undepositedFundsAccounts(t, app)); n != 1 {
			t.Errorf("%d Undeposited funds accounts, want the 1 created", n)
		}
	})

	t.Run("unnumbered when 1200 is taken", func(t *testing.T) {
		app := newGuardedApp(t)
		mkNumberedAccount(t, app, "Prepaid insurance", "1200", "other_current_asset", "prepaid_expenses")
		requireCreated(t, ensure(t, app), "")
	})

	t.Run("a rolled-back transaction leaves no account", func(t *testing.T) {
		app := newGuardedApp(t)
		before, err := app.CountRecords("books_accounts")
		if err != nil {
			t.Fatal(err)
		}
		rollback := errors.New("roll back")
		book := defaultBookID(t, app)
		err = app.RunInTransaction(func(tx core.App) error {
			created, err := ensureUndepositedFunds(tx, book)
			if err != nil {
				return err
			}
			if created == nil || created.Id == "" {
				t.Error("ensureUndepositedFunds created no account inside the transaction")
			}
			return rollback
		})
		if !errors.Is(err, rollback) {
			t.Fatalf("transaction error = %v, want the rollback", err)
		}
		if after, _ := app.CountRecords("books_accounts"); after != before {
			t.Errorf("%d accounts after the rollback, want %d", after, before)
		}
		if n := len(undepositedFundsAccounts(t, app)); n != 0 {
			t.Errorf("%d Undeposited funds accounts after the rollback, want 0", n)
		}
	})
}
