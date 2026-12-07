package books

import (
	"context"
	"encoding/json"
	"fmt"
	"maps"
	"net/http"
	"os"
	"reflect"
	"slices"
	"testing"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/dbx"

	"tinycld.org/core/changesignal"
	"tinycld.org/core/reports"
)

// auditLogView is the view of core's audit_logs that Books reads (spec §5).
const auditLogView = "books_audit_log"

// booksReadRule is the READ rule of every Books collection: a signed-in,
// enabled user whose Books access row in the row's book grants read
// (2100000056 added the book), and the row is in the ?book= a report names
// (2100000058).
const booksReadRule = `(` + booksBookReadTerms + `) && ` + queryBookTerm

// booksBookReadTerms are the terms of Books READ inside its parentheses.
const booksBookReadTerms = `@request.auth.id != "" && @request.auth.disabled != true && @collection.books_access:me.user ?= @request.auth.id && @collection.books_access:me.book ?= book && @collection.books_access:me.can_read ?= true`

// booksAnyBookReadRule is the READ rule of an org-wide Books collection: read
// access in any book.
const booksAnyBookReadRule = `@request.auth.id != "" && @request.auth.disabled != true && @collection.books_access:me.user ?= @request.auth.id && @collection.books_access:me.can_read ?= true`

// wantAuditParentFields are the twenty-one line collections and the field that
// names each one's document (spec §5: the view reads a live line's parent
// from it). A bill payment line names its bill payment (pay-bills cp 4 D2).
var wantAuditParentFields = map[string]string{
	"books_journal_lines":        "entry",
	"books_invoice_lines":        "invoice",
	"books_sales_receipt_lines":  "sales_receipt",
	"books_estimate_lines":       "estimate",
	"books_bill_lines":           "bill",
	"books_expense_lines":        "expense",
	"books_bundle_items":         "bundle",
	"books_estimate_responses":   "estimate",
	"books_payment_applications": "payment",
	"books_bill_payment_lines":   "payment",
	"books_credit_memo_lines":    "credit_memo",
	// A vendor credit's line and its application each name the credit
	// (vendor credit spec §4).
	"books_vendor_credit_lines":        "vendor_credit",
	"books_vendor_credit_applications": "vendor_credit",
	// A vendor refund's line names its refund (vendor refund spec §3.11).
	"books_vendor_refund_lines": "refund",
	// A refund receipt's line names its refund receipt (refund receipt spec §4.1).
	"books_refund_receipt_lines": "refund_receipt",
	// A credit memo's application names the credit memo (apply credit spec §4.1).
	"books_credit_memo_applications": "credit_memo",
	// A deposit's item and its other funds line each name the deposit (bank
	// deposit spec §4.1).
	"books_deposit_items": "deposit",
	"books_deposit_lines": "deposit",
	// An inventory adjustment's line names its adjustment (ADR 3).
	"books_inventory_adjustment_lines": "adjustment",
	// A document send names the document it sent; its doc_type gives the
	// document's collection (email-share plan decision 2).
	"books_document_sends": "document",
	// A purchase order's line names its order (purchase order spec §3.14: every
	// registry the estimate joined).
	"books_purchase_order_lines": "purchase_order",
}

// auditGolden is server/testdata/audit_log_spec.json, which the vitest
// tests/audit-log-fixture.test.ts compares with the fixture (P12).
type auditGolden struct {
	Title             string           `json:"title"`
	Description       string           `json:"description"`
	EventOptions      []reports.Option `json:"eventOptions"`
	RecordTypeOptions []reports.Option `json:"recordTypeOptions"`
	Display           json.RawMessage  `json:"display"`
	Spec              json.RawMessage  `json:"spec"`
}

func readAuditGolden(t *testing.T) auditGolden {
	t.Helper()
	raw, err := os.ReadFile("testdata/audit_log_spec.json")
	if err != nil {
		t.Fatalf("read testdata/audit_log_spec.json: %v", err)
	}
	var g auditGolden
	if err := json.Unmarshal(raw, &g); err != nil {
		t.Fatalf("parse testdata/audit_log_spec.json: %v", err)
	}
	return g
}

// auditAdminOnlyTerm is the term 2100000062 adds to the view's rules: a book's
// and its memberships' rows only for an admin of the book (Q42).
const auditAdminOnlyTerm = ` && ((record_type != "books_books" && record_type != "books_book_members") || @collection.books_access:me.is_admin ?= true)`

// auditAdminOnly are the audited collections whose audit rows only a book's
// admins read (Q42). Their own rules are the access tables' rules, not Books
// READ.
var auditAdminOnly = map[string]bool{"books_books": true, "books_book_members": true}

// Spec §5 "Visibility rule": a reader who can see a record can see its audit
// rows. Every audited collection is readable by every Books reader, so the
// view's rule is Books READ; this fails when either side narrows alone. The
// org-wide books_admins is read with read access in any book. A book's and its
// memberships' rows are narrowed to the book's admins by the view's own term.
func TestAuditLogRuleFollowsAudited(t *testing.T) {
	app := newBooksApp(t)
	names := append(slices.Sorted(maps.Keys(auditedCollections(app))), auditLogView)
	for _, name := range names {
		if auditAdminOnly[name] {
			continue
		}
		col, err := app.FindCollectionByNameOrId(name)
		if err != nil {
			t.Errorf("collection %s: %v", name, err)
			continue
		}
		want := booksReadRule
		switch name {
		case "books_admins":
			want = booksAnyBookReadRule
		case auditLogView:
			want = `(` + booksBookReadTerms + auditAdminOnlyTerm + `) && ` + queryBookTerm
		}
		for rule, got := range map[string]*string{"list": col.ListRule, "view": col.ViewRule} {
			if got == nil {
				t.Errorf("%s %s rule = nil (superusers only), want Books READ", name, rule)
				continue
			}
			if *got != want {
				t.Errorf("%s %s rule =\n%s\nwant Books READ\n%s", name, rule, *got, want)
			}
		}
	}

	view, err := app.FindCollectionByNameOrId(auditLogView)
	if err != nil {
		t.Fatalf("the %s view does not exist: %v", auditLogView, err)
	}
	if view.Type != core.CollectionTypeView {
		t.Errorf("%s is a %s collection, want a view", auditLogView, view.Type)
	}
	for rule, got := range map[string]*string{"create": view.CreateRule, "update": view.UpdateRule, "delete": view.DeleteRule} {
		if got != nil {
			t.Errorf("%s %s rule = %q, want nil (nobody writes the view)", auditLogView, rule, *got)
		}
	}
}

// Each audited collection has one Record type option, and the options are the
// fixture's, in its order (Documents, Lines, Lists, Banking, Settings and
// access), so the next unit that audits a collection labels it.
func TestAuditRecordTypesCoverAudited(t *testing.T) {
	app := newBooksApp(t)
	audited := auditedCollections(app)
	options := auditRecordTypeOptions()
	count := map[string]int{}
	for _, o := range options {
		count[o.Value]++
		if _, ok := audited[o.Value]; !ok {
			t.Errorf("option %q (%s) names a collection that is not audited", o.Value, o.Label)
		}
	}
	for name := range audited {
		if count[name] != 1 {
			t.Errorf("audited collection %s has %d Record type options, want exactly 1", name, count[name])
		}
	}
	if want := readAuditGolden(t).RecordTypeOptions; !reflect.DeepEqual(options, want) {
		t.Errorf("auditRecordTypeOptions() =\n%v\nwant the fixture's AUDIT_RECORD_TYPE_OPTIONS, in order\n%v", options, want)
	}
}

// The view is live through core's change signal: its sources are audit_logs,
// users (the actor's name), the line collections it reads a parent from
// (P10), and books_books, books_book_members and every scoped collection it
// reads a row's book from, and CheckViews accepts them on an app wired as production is.
func TestAuditLogViewIsLive(t *testing.T) {
	changesignal.ResetForTesting()
	app, _ := newRegisteredApp(t)

	if !reflect.DeepEqual(auditParentFields, wantAuditParentFields) {
		t.Errorf("auditParentFields = %v, want %v", auditParentFields, wantAuditParentFields)
	}
	// Core stores each view's sources sorted (changesignal.RegisterView).
	want := append([]string{"audit_logs", "users", "books_books", "books_book_members"}, slices.Collect(maps.Keys(wantAuditParentFields))...)
	want = append(want, bookScopedCollections...)
	slices.Sort(want)
	want = slices.Compact(want)
	got, ok := changesignal.RegisteredViews()[auditLogView]
	if !ok {
		t.Fatalf("Register did not register the %s view; registered views: %v", auditLogView, changesignal.RegisteredViews())
	}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("registered sources of %s = %v, want %v", auditLogView, got, want)
	}
	if err := changesignal.CheckViews(app); err != nil {
		t.Errorf("CheckViews: %v", err)
	}
}

// The view lists exactly its 14 columns: no IP address, user agent or
// metadata (spec §5). Each computed column is cast to text (B1), because
// PocketBase types an uncast expression as json and core's Select and Text
// refuse a json column; created keeps audit_logs' date-time type.
func TestAuditLogViewColumns(t *testing.T) {
	app := newBooksApp(t)
	col, err := app.FindCollectionByNameOrId(auditLogView)
	if err != nil {
		t.Fatalf("the %s view does not exist: %v", auditLogView, err)
	}
	var names []string
	types := map[string]string{}
	for _, f := range col.Fields {
		names = append(names, f.GetName())
		types[f.GetName()] = f.Type()
	}
	want := []string{
		"id", "book", "created", "actor", "actor_name", "event", "event_shown", "record_type", "record_id", "record_label",
		"changes", "snapshot", "parent_type", "parent_id", "history_type", "history_id",
	}
	if !reflect.DeepEqual(slices.Sorted(slices.Values(names)), slices.Sorted(slices.Values(want))) {
		t.Errorf("%s columns = %v, want exactly %v", auditLogView, names, want)
	}
	for _, hidden := range []string{"ip_address", "user_agent", "metadata"} {
		if slices.Contains(names, hidden) {
			t.Errorf("%s lists %s, which the view must leave out", auditLogView, hidden)
		}
	}
	for _, name := range []string{"actor", "actor_name", "event", "event_shown", "parent_type", "parent_id", "history_type", "history_id"} {
		if types[name] != core.FieldTypeText {
			t.Errorf("%s.%s is a %q field, want text (a CAST(… AS TEXT) column, B1)", auditLogView, name, types[name])
		}
	}
	if types["created"] != core.FieldTypeAutodate {
		t.Errorf("%s.created is a %q field, want autodate (audit_logs.created, bare)", auditLogView, types["created"])
	}
}

// auditViewRow is the books_audit_log row of one audit_logs row.
func auditViewRow(t testing.TB, app core.App, auditID string) *core.Record {
	t.Helper()
	r, err := app.FindRecordById(auditLogView, auditID)
	if err != nil {
		t.Fatalf("find the %s row of audit row %s: %v", auditLogView, auditID, err)
	}
	return r
}

// Q42: a book's rename and a new member are audited, and the view files both
// rows under that book.
func TestAuditLog_BookAndMemberChangesAreAudited(t *testing.T) {
	app, _ := newAuditedApp(t)
	b := mkBook(t, app, "Second", "second", "none")
	owner := namedUser(t, app, "owner", "Olive Owner")
	member := namedUser(t, app, "member", "Mia Member")
	const memberID = "bkmember0000001"

	apiSeq(t, app,
		apiReq{
			method: http.MethodPatch, url: "/api/collections/books_books/records/" + b.Id,
			token: tokenFor(t, owner), body: `{"name":"Second renamed"}`, want: http.StatusOK,
		},
		apiReq{
			method: http.MethodPost, url: "/api/collections/books_book_members/records",
			token: tokenFor(t, owner), want: http.StatusOK,
			body: `{"id":"` + memberID + `","book":"` + b.Id + `","user":"` + member.Id + `","role":"bookkeeper"}`,
		},
	)

	renamed := awaitAuditRow(t, app, "books_books", "updated", b.Id)
	added := awaitAuditRow(t, app, "books_book_members", "created", memberID)
	if got := renamed.GetString("resource_label"); got != "Second renamed" {
		t.Errorf("the rename's label = %q, want the book's name", got)
	}
	if got, want := added.GetString("resource_label"), userLabel(app, member.Id)+" (Bookkeeper)"; got != want {
		t.Errorf("the new member's label = %q, want %q", got, want)
	}
	for _, row := range []*core.Record{renamed, added} {
		if got := auditViewRow(t, app, row.Id).GetString("book"); got != b.Id {
			t.Errorf("%s audit row's book = %q, want book B %q", row.GetString("resource_type"), got, b.Id)
		}
	}
}

// A book's create through REST leaves one audit row, the book's: the settings
// and number sequences the lifecycle hook writes are Go writes, which core's
// request hooks never see. The hook clears copy_from with a raw UPDATE, so a
// later change's diff does not name it.
func TestAuditLog_BookCreateLeavesOneRow(t *testing.T) {
	app, _ := newAuditedApp(t)
	owner := mkUser(t, app, "owner")
	const bookID = "bkbookcopy00001"
	// A row to copy, so the copy writes rows of its own.
	mkAccount(t, app, "Checking", "bank", "checking")
	before := countOf(t, app, "audit_logs", nil)

	apiSeq(t, app,
		apiReq{
			method: http.MethodPost, url: "/api/collections/books_books/records",
			token: tokenFor(t, owner), want: http.StatusOK,
			body: `{"id":"` + bookID + `","name":"Copy","slug":"copy","default_level":"none","copy_from":"` +
				defaultBookID(t, app) + `","copy_kinds":["accounts"]}`,
		},
		apiReq{
			method: http.MethodPatch, url: "/api/collections/books_books/records/" + bookID,
			token: tokenFor(t, owner), body: `{"name":"Copy renamed"}`, want: http.StatusOK,
		},
	)
	awaitAuditRow(t, app, "books_books", "created", bookID)
	renamed := awaitAuditRow(t, app, "books_books", "updated", bookID)
	drainAuditJobs(t, app)

	if n := countOf(t, app, "books_doc_sequences", dbx.HashExp{"book": bookID}); n == 0 {
		t.Fatal("the new book has no number sequences: the lifecycle hook did not run")
	}
	if n := countOf(t, app, "books_accounts", dbx.HashExp{"book": bookID}); n == 0 {
		t.Fatal("the new book has no accounts: the copy did not run")
	}
	if got := countOf(t, app, "audit_logs", nil) - before; got != 2 {
		t.Errorf("the create and the rename left %d audit rows, want 2 (the book's own)", got)
	}
	changes := auditJSONField(t, renamed, "changes")
	for _, field := range []string{"copy_from", "copy_kinds"} {
		if _, ok := changes[field]; ok {
			t.Errorf("the rename's diff names %s: %v", field, changes)
		}
	}
	if _, ok := changes["name"]; !ok {
		t.Errorf("the rename's diff = %v, want the name", changes)
	}
}

// visibleAuditTypes are the record types of the books_audit_log rows that
// reader's list rule passes, with no ?book=.
func visibleAuditTypes(t testing.TB, app core.App, reader *core.Record) map[string]bool {
	t.Helper()
	col, err := app.FindCollectionByNameOrId(auditLogView)
	if err != nil {
		t.Fatal(err)
	}
	rows, err := app.FindAllRecords(auditLogView)
	if err != nil {
		t.Fatal(err)
	}
	info := &core.RequestInfo{Auth: reader, Query: map[string]string{}}
	seen := map[string]bool{}
	for _, row := range rows {
		ok, err := app.CanAccessRecord(row, info, col.ListRule)
		if err != nil {
			t.Fatalf("the list rule of %s on row %s: %v", auditLogView, row.Id, err)
		}
		if ok {
			seen[row.GetString("record_type")] = true
		}
	}
	return seen
}

// reportAuditLabels are the Record cells of the shipped Audit Log that reader
// runs with ?book=bookID over all dates, as core's run endpoint passes the
// query string.
func reportAuditLabels(t *testing.T, app core.App, reader *core.Record, bookID string) map[string]bool {
	t.Helper()
	spec, loaded, err := reports.Load(auditLogShipped().Spec)
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	period, err := json.Marshal(auditAllDates)
	if err != nil {
		t.Fatal(err)
	}
	res, err := reports.Run(context.Background(), app, reports.Request{
		Spec: spec, Loaded: loaded, Auth: reader, Live: auditLogShipped().Live,
		Params:  map[string]json.RawMessage{"period": period},
		Query:   map[string]string{"book": bookID},
		Options: reports.Options{Today: auditToday},
	})
	if err != nil {
		t.Fatalf("Run: %v", err)
	}
	seen := map[string]bool{}
	for _, label := range auditRecords(res) {
		seen[label] = true
	}
	return seen
}

// requireAuditVisibility checks, through the view's list rule and through a
// ?book= run of the Audit Log, that reader sees each row in want (by record
// label, with its record type for the rule check) exactly when want says.
func requireAuditVisibility(t *testing.T, app core.App, name string, reader *core.Record, bookID string, want map[auditRowKey]bool) {
	t.Helper()
	byRule := visibleAuditTypes(t, app, reader)
	byReport := reportAuditLabels(t, app, reader, bookID)
	for row, visible := range want {
		if byRule[row.recordType] != visible {
			t.Errorf("%s: the list rule shows %s rows = %v, want %v", name, row.recordType, byRule[row.recordType], visible)
		}
		if byReport[row.label] != visible {
			t.Errorf("%s: the Audit Log run with ?book= shows %q (%s) = %v, want %v", name, row.label, row.recordType, byReport[row.label], visible)
		}
	}
}

// auditRowKey names one audit row of a visibility test: its record type and
// its label, unique in the test.
type auditRowKey struct{ recordType, label string }

// Q42: the audit rows of a book and of its memberships are shown only to an
// admin of that book; its other rows to every reader of it.
func TestAuditLog_OnlyABooksAdminsSeeMembershipRows(t *testing.T) {
	app := newBooksApp(t)
	registerBooksSources(t)
	a := defaultBookID(t, app)
	b := mkBook(t, app, "Second", "second", "read_only")
	bookkeeperB := mkUser(t, app, "member")
	addMember(t, app, b.Id, bookkeeperB, "bookkeeper")
	adminB := mkUser(t, app, "member")
	addMember(t, app, b.Id, adminB, "admin")
	// An admin of A only still reads B (its default level), so a hidden row
	// for them is the admin term's doing.
	adminA := mkUser(t, app, "member")
	addMember(t, app, a, adminA, "admin")
	membership, err := app.FindFirstRecordByFilter("books_book_members", "book = {:b} && user = {:u}",
		dbx.Params{"b": b.Id, "u": bookkeeperB.Id})
	if err != nil {
		t.Fatal(err)
	}
	customer := saveRecord(t, app, "books_customers", map[string]any{"book": b.Id, "display_name": "Acme", "code": "ACME"})

	mkAuditRow(t, app, auditRowInput{action: "updated", resourceType: "books_books", resourceID: b.Id, label: "Second"})
	mkAuditRow(t, app, auditRowInput{action: "created", resourceType: "books_book_members", resourceID: membership.Id, label: "Member added"})
	mkAuditRow(t, app, auditRowInput{action: "created", resourceType: "books_customers", resourceID: customer.Id, label: "Acme"})
	// A removed membership keeps its book in the delete snapshot.
	mkAuditRow(t, app, auditRowInput{
		action: "deleted", resourceType: "books_book_members", resourceID: "bkgonemember001", label: "Member removed",
		snapshot: map[string]any{"id": "bkgonemember001", "book": b.Id, "user": adminA.Id, "role": "read_only"},
	})

	cases := []struct {
		name    string
		reader  *core.Record
		members bool
	}{
		{"bookkeeper of B", bookkeeperB, false},
		{"admin of B", adminB, true},
		{"admin of A only", adminA, false},
	}
	for _, c := range cases {
		requireAuditVisibility(t, app, c.name, c.reader, b.Id, map[auditRowKey]bool{
			{"books_customers", "Acme"}:              true,
			{"books_books", "Second"}:                c.members,
			{"books_book_members", "Member added"}:   c.members,
			{"books_book_members", "Member removed"}: c.members,
		})
	}
}

// Q42 through REST: a Books admin (a books_admins row, admin in every book)
// who is not a member of B renames B. The row is B's: B's admins, the Books
// admin and an org owner who is not a member of B see it; a bookkeeper of B
// does not.
func TestAuditLog_BooksAdminsRenameIsSeenByBAdmins(t *testing.T) {
	app, _ := newAuditedApp(t)
	registerBooksSources(t)
	b := mkBook(t, app, "Second", "second", "none")
	booksAdmin := mkUser(t, app, "member")
	makeBooksAdmin(t, app, booksAdmin)
	bookkeeperB := mkUser(t, app, "member")
	addMember(t, app, b.Id, bookkeeperB, "bookkeeper")
	adminB := mkUser(t, app, "member")
	addMember(t, app, b.Id, adminB, "admin")
	owner := mkUser(t, app, "owner")
	if n := countOf(t, app, "books_book_members", dbx.HashExp{"book": b.Id, "user": booksAdmin.Id}); n != 0 {
		t.Fatalf("the Books admin has %d memberships of B, want 0", n)
	}

	apiSeq(t, app, apiReq{
		method: http.MethodPatch, url: "/api/collections/books_books/records/" + b.Id,
		token: tokenFor(t, booksAdmin), body: `{"name":"Second renamed"}`, want: http.StatusOK,
	})
	awaitAuditRow(t, app, "books_books", "updated", b.Id)

	rename := auditRowKey{"books_books", "Second renamed"}
	for _, c := range []struct {
		name    string
		reader  *core.Record
		visible bool
	}{
		{"admin of B", adminB, true},
		{"Books admin, not a member of B", booksAdmin, true},
		{"org owner, not a member of B", owner, true},
		{"bookkeeper of B", bookkeeperB, false},
	} {
		requireAuditVisibility(t, app, c.name, c.reader, b.Id, map[auditRowKey]bool{rename: c.visible})
	}
}

// Q39, as the human ruled: the audit rows of a deleted book stay, and only a
// superuser reads them. They keep the deleted book's id, so no book's reader
// gets them, not even an admin of the oldest book: the book's own delete row,
// the delete rows of its settings and sequences (with the book in their
// snapshot), and their earlier rows, which have no snapshot and no live row
// once the book's delete removed them.
func TestAuditLog_ADeletedBooksRowsAreReadOnlyByASuperuser(t *testing.T) {
	app, _ := newAuditedApp(t)
	registerBooksSources(t)
	oldest := defaultBookID(t, app)
	b := mkBook(t, app, "Gone", "gone", "none")
	booksAdmin := mkUser(t, app, "member")
	makeBooksAdmin(t, app, booksAdmin)
	adminOldest := mkUser(t, app, "member")
	addMember(t, app, oldest, adminOldest, "admin")
	settings, err := app.FindFirstRecordByData("books_settings", "book", b.Id)
	if err != nil {
		t.Fatal(err)
	}
	sequence, err := app.FindFirstRecordByData("books_doc_sequences", "book", b.Id)
	if err != nil {
		t.Fatal(err)
	}
	mkAuditRow(t, app, auditRowInput{action: "updated", resourceType: "books_settings", resourceID: settings.Id, label: "Gone settings edited"})
	mkAuditRow(t, app, auditRowInput{action: "updated", resourceType: "books_doc_sequences", resourceID: sequence.Id, label: "Gone sequence edited"})

	apiReq{
		method: http.MethodDelete, url: booksRecordsURL + "/" + b.Id,
		token: tokenFor(t, booksAdmin), want: http.StatusNoContent,
	}.run(t, app)
	awaitAuditRow(t, app, "books_books", "deleted", b.Id)
	mkAuditRow(t, app, auditRowInput{
		action: "deleted", resourceType: "books_settings", resourceID: settings.Id, label: "Gone settings",
		snapshot: map[string]any{"id": settings.Id, "book": b.Id},
	})
	mkAuditRow(t, app, auditRowInput{
		action: "deleted", resourceType: "books_doc_sequences", resourceID: sequence.Id, label: "Gone sequence",
		snapshot: map[string]any{"id": sequence.Id, "book": b.Id},
	})

	gone := map[auditRowKey]bool{
		{"books_books", "Gone"}:                         false,
		{"books_settings", "Gone settings"}:             false,
		{"books_doc_sequences", "Gone sequence"}:        false,
		{"books_settings", "Gone settings edited"}:      false,
		{"books_doc_sequences", "Gone sequence edited"}: false,
	}
	requireAuditVisibility(t, app, "admin of the oldest book", adminOldest, oldest, gone)

	// Core runs a report only as a signed-in user, so the superuser reads the
	// rows through the list API.
	var labels []string
	for row := range gone {
		labels = append(labels, fmt.Sprintf(`"record_label":%q`, row.label))
	}
	apiReq{
		method: http.MethodGet, url: "/api/collections/" + auditLogView + "/records?perPage=500&fields=record_label",
		token: tokenFor(t, mkSuperuser(t, app)), want: http.StatusOK, content: labels,
	}.run(t, app)
}

// A record deleted from a book takes that book from its own delete row's
// snapshot for every audit row of it, its create and update rows included,
// which carry no snapshot. A row of a deleted record with no delete snapshot
// has no book, so only a superuser reads it: no row falls to the oldest
// book, whose readers need not read the other books.
func TestAuditLog_ADeletedRecordsRowsStayInItsBook(t *testing.T) {
	app, _ := newAuditedApp(t)
	registerBooksSources(t)
	oldest := defaultBookID(t, app)
	b := mkBook(t, app, "Second", "second", "none")
	adminOldest := mkUser(t, app, "member")
	addMember(t, app, oldest, adminOldest, "admin")
	readerOldest := mkUser(t, app, "member")
	addMember(t, app, oldest, readerOldest, "bookkeeper")
	adminB := mkUser(t, app, "member")
	addMember(t, app, b.Id, adminB, "admin")
	bookkeeperB := mkUser(t, app, "member")
	addMember(t, app, b.Id, bookkeeperB, "bookkeeper")
	leaver := mkUser(t, app, "member")

	customer := saveRecord(t, app, "books_customers", map[string]any{"book": b.Id, "display_name": "Acme", "code": "ACME"})
	invoice := mkInvoiceRow(t, app, customer, map[string]any{"book": b.Id})
	addMember(t, app, b.Id, leaver, "bookkeeper")
	membership, err := app.FindFirstRecordByFilter("books_book_members", "book = {:b} && user = {:u}",
		dbx.Params{"b": b.Id, "u": leaver.Id})
	if err != nil {
		t.Fatal(err)
	}
	shortcut := saveRecord(t, app, "books_sidebar_shortcuts", map[string]any{
		"book": b.Id, "user": bookkeeperB.Id, "items": []map[string]string{{"kind": "screen", "ref": "customers"}},
	})
	override := grantOverride(t, app, b.Id, bookkeeperB, time.Now().Add(24*time.Hour))

	// Each record is updated, then deleted, as core audits it: an update row
	// with no snapshot, then a delete row whose snapshot holds the book.
	type gone struct {
		record *core.Record
		label  string
	}
	records := []gone{
		{invoice, "Invoice 1001"},
		{membership, "Leaver"},
		{shortcut, "Shortcuts"},
		{override, "Override"},
	}
	for _, g := range records {
		name := g.record.Collection().Name
		mkAuditRow(t, app, auditRowInput{action: "updated", resourceType: name, resourceID: g.record.Id, label: g.label + " edited"})
		if err := app.Delete(g.record); err != nil {
			t.Fatalf("delete %s: %v", name, err)
		}
		mkAuditRow(t, app, auditRowInput{
			action: "deleted", resourceType: name, resourceID: g.record.Id, label: g.label,
			snapshot: map[string]any{"id": g.record.Id, "book": b.Id},
		})
	}
	// A deleted record with no delete row, as for a delete core failed to
	// audit: its update row has no book to take.
	unaudited := saveRecord(t, app, "books_customers", map[string]any{"book": b.Id, "display_name": "Brio", "code": "BRIO"})
	mkAuditRow(t, app, auditRowInput{action: "updated", resourceType: "books_customers", resourceID: unaudited.Id, label: "Brio edited"})
	if err := app.Delete(unaudited); err != nil {
		t.Fatal(err)
	}

	inB := func(adminOnlyVisible, otherVisible bool) map[auditRowKey]bool {
		want := map[auditRowKey]bool{}
		for _, g := range records {
			name := g.record.Collection().Name
			visible := otherVisible
			if name == "books_book_members" {
				visible = adminOnlyVisible
			}
			want[auditRowKey{name, g.label}] = visible
			want[auditRowKey{name, g.label + " edited"}] = visible
		}
		return want
	}
	noBook := auditRowKey{"books_customers", "Brio edited"}

	none := inB(false, false)
	none[noBook] = false
	requireAuditVisibility(t, app, "admin of the oldest book", adminOldest, oldest, none)
	requireAuditVisibility(t, app, "bookkeeper of the oldest book", readerOldest, oldest, none)
	requireAuditVisibility(t, app, "bookkeeper of B", bookkeeperB, b.Id, inB(false, true))
	requireAuditVisibility(t, app, "admin of B", adminB, b.Id, inB(true, true))
	// requireAuditVisibility reads the list rule by record type, and no reader
	// of B reads any customer row here, so the row with no book is also
	// checked by label.
	for _, reader := range []*core.Record{bookkeeperB, adminB} {
		if reportAuditLabels(t, app, reader, b.Id)[noBook.label] {
			t.Errorf("a reader of B reads %q, a row of a deleted record with no delete snapshot", noBook.label)
		}
		if visibleAuditTypes(t, app, reader)[noBook.recordType] {
			t.Errorf("the list rule shows a reader of B the %s row with no book", noBook.recordType)
		}
	}

	var labels []string
	for row := range inB(true, true) {
		labels = append(labels, fmt.Sprintf(`"record_label":%q`, row.label))
	}
	labels = append(labels, fmt.Sprintf(`"record_label":%q`, noBook.label))
	apiReq{
		method: http.MethodGet, url: "/api/collections/" + auditLogView + "/records?perPage=500&fields=record_label",
		token: tokenFor(t, mkSuperuser(t, app)), want: http.StatusOK, content: labels,
	}.run(t, app)
}

// A row with no book written before the first book was made is from before
// books were split, when there was one book, so it is the first book's: a
// reader of the first book reads it. A row with no book written after it is
// read only by a superuser. A deleted book with no create row after the
// first book's could be the first book, so then the early row has no book
// either.
func TestAuditLog_ARowFromBeforeTheSplitIsTheFirstBooks(t *testing.T) {
	app, _ := newAuditedApp(t)
	registerBooksSources(t)
	first := defaultBookID(t, app)
	b := mkBook(t, app, "Second", "second", "none")
	reader := mkUser(t, app, "member")
	addMember(t, app, first, reader, "bookkeeper")
	adminB := mkUser(t, app, "member")
	addMember(t, app, b.Id, adminB, "admin")

	const early, late = "Vendor edited before the split", "Product edited after the split"
	beforeSplit := time.Date(2020, 1, 2, 3, 4, 5, 0, time.UTC)
	mkAuditRow(t, app, auditRowInput{action: "updated", resourceType: "books_vendors", resourceID: "presplitvendor1", label: early, created: beforeSplit})
	mkAuditRow(t, app, auditRowInput{action: "updated", resourceType: "books_products", resourceID: "postsplitprod01", label: late})

	sees := func(name string, r *core.Record, book string, want map[auditRowKey]bool) {
		t.Helper()
		requireAuditVisibility(t, app, name, r, book, want)
	}
	firstReads := func(earlyVisible bool) map[auditRowKey]bool {
		return map[auditRowKey]bool{{"books_vendors", early}: earlyVisible, {"books_products", late}: false}
	}
	sees("reader of the first book", reader, first, firstReads(true))
	// B's admin also reads the first book (its default level), so B is
	// checked by the ?book= run only.
	if reportAuditLabels(t, app, adminB, b.Id)[early] {
		t.Errorf("a run of B lists %q, a row of the first book", early)
	}

	// A deleted book whose create row is not after the first book's: it may
	// be the first book, so the early row no longer has one.
	mkAuditRow(t, app, auditRowInput{action: "deleted", resourceType: "books_books", resourceID: "deletedbook0001", label: "Deleted book",
		snapshot: map[string]any{"name": "Deleted book"}})
	sees("reader of the first book, a book deleted", reader, first, firstReads(false))

	// Its create row is after the first book's: it was made later, so the
	// first book is still the live oldest one.
	mkAuditRow(t, app, auditRowInput{action: "created", resourceType: "books_books", resourceID: "deletedbook0001", label: "Deleted book made"})
	sees("reader of the first book, a later book deleted", reader, first, firstReads(true))

	apiReq{
		method: http.MethodGet, url: "/api/collections/" + auditLogView + "/records?perPage=500&fields=record_label",
		token: tokenFor(t, mkSuperuser(t, app)), want: http.StatusOK,
		content: []string{fmt.Sprintf(`"record_label":%q`, early), fmt.Sprintf(`"record_label":%q`, late)},
	}.run(t, app)
}
