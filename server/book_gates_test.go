package books

import (
	"net/http"
	"strings"
	"testing"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

// Each Go access check reads the level in the record's own book. In these
// tests the records stay in the default book, which the env built, and the
// user holds a better level in a second book made afterwards. A check that
// read the wrong book, or the best level over all books, lets the user
// through.

// otherBookUser is a member whose level in the default book is mainRole ("" for
// the default book's default level) and who is otherRole in a second book.
func otherBookUser(t *testing.T, app core.App, mainRole, otherRole string) *core.Record {
	t.Helper()
	user := mkUser(t, app, "member")
	if mainRole != "" {
		addMember(t, app, defaultBookID(t, app), user, mainRole)
	}
	other := mkBook(t, app, "Second", "second", "none")
	addMember(t, app, other.Id, user, otherRole)
	return user
}

func TestBookGates_AWriterOfAnotherBookCannotSendOrPreviewAStatement(t *testing.T) {
	env := newSREnv(t)
	stored := env.statement(t, env.aspen)
	user := otherBookUser(t, env.app, "read_only", "bookkeeper")
	token := tokenFor(t, user)
	client := newSRClient(t, env.app)

	srRequireRefusal(t, "a preview of the default book's customer",
		client.do(token, http.MethodPost, srPreviewURL, srPreviewBody(statementTypeOpenItems, srDay, "", "", env.aspen.Id)),
		http.StatusForbidden, msgStatementNoAccess)

	answer := srAnswerOf(t, client.do(token, http.MethodPost, srSendURL, srSendBody(srSendItem{ID: stored.Id, To: srAddress})))
	if msg, _ := answer.failure(stored.Id); len(answer.Sent) != 0 || msg != msgStatementNoAccess {
		t.Errorf("answer %+v, want no statement sent and the failure %q", answer, msgStatementNoAccess)
	}
	if n := len(env.captured(t)); n != 0 {
		t.Errorf("%d messages sent, want 0", n)
	}
}

func TestBookGates_AWriterOfAnotherBookCannotSendADocument(t *testing.T) {
	env := newDSEnv(t)
	inv := env.doc(t, "invoice", "posted", nil)
	user := otherBookUser(t, env.app, "read_only", "bookkeeper")
	item := dsItem{Kind: "invoice", ID: inv.Id, To: dsTo}

	client := newSRClient(t, env.app)
	answer := dsAnswerOf(t, client.do(tokenFor(t, user), http.MethodPost, dsSendURL, dsBody(item)))
	requireFailed(t, answer, item, msgDocumentNoAccess)
	if n := env.sender.calls(); n != 0 {
		t.Errorf("%d emails sent, want 0", n)
	}
}

// The update rule refuses a writer's status change before the request hook,
// so the check is called as the hook calls it. The request also names the
// other book, so a check that read the request's book instead of the stored
// one lets the admin of that book through.
func TestBookGates_AnAdminOfAnotherBookCannotCloseOrReopenAnOrder(t *testing.T) {
	pe := newPOEnv(t)
	order, _, _ := pe.oneOrder(t)
	user := otherBookUser(t, pe.app, "", "admin")
	other, err := pe.app.FindFirstRecordByData("books_books", "slug", "second")
	if err != nil {
		t.Fatal(err)
	}
	statusChange := func(auth *core.Record, to string) error {
		record := reload(t, pe.app, "books_purchase_orders", order.Id)
		record.Set("book", other.Id)
		record.Set("status", to)
		return checkOrderStatusRequest(&core.RecordRequestEvent{
			RequestEvent: &core.RequestEvent{App: pe.app, Auth: auth},
			Record:       record,
		}, to)
	}
	for _, to := range []string{statusClosed, statusOpen} {
		if err := statusChange(user, to); err == nil || !strings.Contains(err.Error(), msgPOAdminOnly) {
			t.Errorf("status %s by an admin of another book: err %v, want %q", to, err, msgPOAdminOnly)
		}
	}
	addMember(t, pe.app, defaultBookID(t, pe.app), user, "admin")
	if err := statusChange(user, statusClosed); err != nil {
		t.Errorf("close by an admin of the order's book: %v, want it allowed", err)
	}
}

func TestBookGates_AnAdminOfAnotherBookCannotUndoAReconciliation(t *testing.T) {
	r := newRtEnv(t)
	_, latest := r.rtPair(t)
	user := otherBookUser(t, r.app, "", "admin")
	r.undo(t, user, latest).requireRefusal(t, msgUndoNotAdmin+".")
	requireReconStatus(t, r.app, latest, reconcileFinished)
}

func TestBookGates_TheRebuildRefusesAnAdminOfOneBook(t *testing.T) {
	app := newBooksApp(t)
	user := mkUser(t, app, "member")
	addMember(t, app, defaultBookID(t, app), user, "admin")
	mkBook(t, app, "Second", "second", "none")
	apiReq{
		method: http.MethodPost,
		url:    "/api/books/balances/rebuild",
		token:  tokenFor(t, user),
		want:   http.StatusForbidden,
		before: bindBalanceRoutes,
	}.run(t, app)
}

// The user has a books_access row in each book. addViewerShare adds nothing to
// a share that exists, so this holds with or without shareBooksReport's
// check of each user once; it guards the outcome, not that check.
func TestBookGates_AReaderOfTwoBooksGetsOneReportShare(t *testing.T) {
	app := newSharesApp(t)
	mkUser(t, app, "owner")
	user := mkUser(t, app, "member")
	mkBook(t, app, "Second", "second", "read_only")
	report := shipReports(t, app)
	requireViewer(t, app, report, user, "a reader of two books")
}

// The document kind's view rule lets any signed-in user load the row, so the
// route's own book check is what refuses it.
func TestBookGates_ThePDFRouteRefusesARecordOfAnUnreadableBook(t *testing.T) {
	withDocumentKind(t, "test-account", documentKind{Collection: "books_accounts",
		Build: func(core.App, *core.Record) (pdfDocument, error) {
			return testDocument("x", 1), nil
		},
		FileName: func(pdfDocument) string { return "x" }})
	app := newBooksApp(t)
	account := saveRecord(t, app, "books_accounts", map[string]any{
		"name": "Service Sales", "type": "income", "detail_type": "service_income", "currency": "USD",
	})
	col, err := app.FindCollectionByNameOrId("books_accounts")
	if err != nil {
		t.Fatal(err)
	}
	open := `@request.auth.id != ""`
	col.ViewRule = &open
	if err := app.Save(col); err != nil {
		t.Fatalf("save the view rule: %v", err)
	}
	main := reload(t, app, "books_books", defaultBookID(t, app))
	main.Set("default_level", "none")
	if err := app.Save(main); err != nil {
		t.Fatalf("close the default book: %v", err)
	}
	user := otherBookUser(t, app, "", "read_only")
	pdfReq(t, app, "/api/books/pdf/test-account/"+account.Id, tokenFor(t, user), http.StatusForbidden)
}
