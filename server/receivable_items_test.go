package books

import (
	"context"
	"fmt"
	"net/http"
	"slices"
	"sort"
	"strings"
	"testing"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tests"
	"github.com/pocketbase/dbx"

	"tinycld.org/core/changesignal"
	"tinycld.org/core/reports"
)

// The stored receivable items (A/R Aging spec §4 Data): one row per posted
// Accounts receivable line (source line) and one per application of a posted
// payment (source application), each given to its item. Rows are read as a
// superuser by their source, unless a test says it reads them as a reader.

// arBook is a migrated app with the ledger hooks, the invoice and credit memo
// guards, the payment guards and both forms hosts bound, Books' report
// sources registered, the e2e chart's 1100 Accounts receivable and 4000
// Consulting Income, a Books read-only reader and a user with Books level
// none. docs posts invoices, payments and credit memos through their guards.
type arBook struct {
	app                *tests.TestApp
	reader, none       *core.Record
	receivable, income *core.Record
	docs               *paymentEnv
}

func newARBook(t *testing.T) arBook {
	t.Helper()
	app := newBooksApp(t)
	registerLedger(app)
	registerSalesDocGuards(app, invoiceKind)
	registerSalesDocGuards(app, creditMemoKind)
	registerPaymentGuards(app)
	// Core keeps one set of bound hosts per app, so both are bound in one call.
	bindHostsByKey(t, app, invoiceKind.HostKey, creditMemoHostKey)
	pe := paymentEnvOn(t, app)
	registerBooksSources(t)
	return arBook{
		app: app, reader: pe.users.readOnly, none: pe.users.none,
		receivable: pe.receivable, income: pe.revenue, docs: pe,
	}
}

// arInvoice posts an invoice of customer dated date, due dueDate, with one
// non-taxable line of cents.
func arInvoice(t *testing.T, b arBook, customer *core.Record, date, dueDate string, cents int) *core.Record {
	t.Helper()
	inv, err := newInvoice(b.app, customer, map[string]any{"date": date, "due_date": dueDate})
	if err != nil {
		t.Fatalf("save a draft invoice: %v", err)
	}
	mkInvoiceLine(t, b.app, inv, 0, item(b.docs.service, 1, int64(cents), false))
	return mustPostInvoice(t, b.app, inv.Id, b.docs.users.bookkeeper.Id)
}

// arPayment posts a payment of customer dated date of cents; applied maps an
// invoice id to the cents applied to it.
func arPayment(t *testing.T, b arBook, customer *core.Record, date string, cents int, applied map[string]int) *core.Record {
	t.Helper()
	p := b.docs.mkPayment(t, map[string]any{"customer": customer.Id, "date": date, "amount": cents})
	arApply(t, b, p, applied)
	return mustPostPayment(t, b.app, p.Id, b.docs.users.bookkeeper.Id)
}

// arApply saves one application of payment per invoice of applied, in invoice
// id order.
func arApply(t *testing.T, b arBook, payment *core.Record, applied map[string]int) {
	t.Helper()
	invoices := make([]string, 0, len(applied))
	for id := range applied {
		invoices = append(invoices, id)
	}
	sort.Strings(invoices)
	for i, id := range invoices {
		if _, err := saveNew(b.app, "books_payment_applications", map[string]any{
			"payment": payment.Id, "invoice": id, "amount": applied[id], "position": i,
		}); err != nil {
			t.Fatalf("save application %d: %v", i+1, err)
		}
	}
}

// arCreditMemo posts a credit memo of customer dated date with one
// non-taxable line of cents.
func arCreditMemo(t *testing.T, b arBook, customer *core.Record, date string, cents int) *core.Record {
	t.Helper()
	memo, err := saveNew(b.app, "books_credit_memos", map[string]any{
		"customer": customer.Id, "status": "draft", "date": date,
	})
	if err != nil {
		t.Fatalf("save a draft credit memo: %v", err)
	}
	if _, err := newCreditMemoLine(b.app, memo, 0, item(b.docs.service, 1, int64(cents), false)); err != nil {
		t.Fatalf("save the credit memo line: %v", err)
	}
	return mustPostCreditMemo(t, b.app, memo.Id, b.docs.users.bookkeeper.Id)
}

// arJournalPrefix gives manual entries the "JE-" numbers the seeded book and
// the e2e book print.
func arJournalPrefix(t *testing.T, b arBook) {
	t.Helper()
	seq := reload(t, b.app, "books_doc_sequences", "booksseqjournal")
	seq.Set("prefix", "JE-")
	if err := b.app.Save(seq); err != nil {
		t.Fatalf("set the journal prefix: %v", err)
	}
}

// arRow is one stored receivable row.
type arRow struct {
	id, customer, entry, date, currency string
	debit, credit                       int
	item, kind, number, due             string
	// seq is the integer the item's number formats (server/numbering.go).
	seq int
}

func (r arRow) net() int { return r.debit - r.credit }

// arRows are the stored rows of one source (receivableSourceLine or
// receivableSourceApplication).
func arRows(t *testing.T, app core.App, source string) []arRow {
	t.Helper()
	records, err := app.FindAllRecords(receivableItemsCollection, dbx.HashExp{"source": source})
	if err != nil {
		t.Fatalf("read the %s rows: %v", source, err)
	}
	out := make([]arRow, len(records))
	for i, r := range records {
		out[i] = arRow{
			id: r.Id, customer: r.GetString("customer"), entry: r.GetString("entry"),
			date: r.GetString("date"), currency: r.GetString("currency"),
			debit: r.GetInt("debit"), credit: r.GetInt("credit"),
			item: r.GetString("item"), kind: r.GetString("item_kind"),
			number: r.GetString("item_number"), due: r.GetString("due_date"),
			seq: r.GetInt("item_seq"),
		}
	}
	return out
}

func rowsWhere(rows []arRow, keep func(arRow) bool) []arRow {
	var out []arRow
	for _, r := range rows {
		if keep(r) {
			out = append(out, r)
		}
	}
	return out
}

func ofItem(rows []arRow, item string) []arRow {
	return rowsWhere(rows, func(r arRow) bool { return r.item == item })
}

func ofEntry(rows []arRow, entry string) []arRow {
	return rowsWhere(rows, func(r arRow) bool { return r.entry == entry })
}

func netOf(rows []arRow) int {
	sum := 0
	for _, r := range rows {
		sum += r.net()
	}
	return sum
}

// allRows are the stored rows of both sources.
func allRows(t *testing.T, app core.App) []arRow {
	t.Helper()
	return append(arRows(t, app, receivableSourceLine), arRows(t, app, receivableSourceApplication)...)
}

// oneRow fails unless rows holds exactly one row.
func oneRow(t *testing.T, what string, rows []arRow) arRow {
	t.Helper()
	if len(rows) != 1 {
		t.Fatalf("%s: %d rows, want 1: %+v", what, len(rows), rows)
	}
	return rows[0]
}

// requireOneItem fails unless rows share one item, kind, number and due day
// and add up to want.
func requireOneItem(t *testing.T, what string, rows []arRow, item string, want int) {
	t.Helper()
	if len(rows) == 0 {
		t.Fatalf("%s: no rows", what)
	}
	for _, r := range rows {
		if r.item != item || r.kind != rows[0].kind || r.number != rows[0].number || r.seq != rows[0].seq || r.due != rows[0].due {
			t.Errorf("%s: row %+v, want item %s with the kind, number, sequence and due day of %+v", what, r, item, rows[0])
		}
	}
	if got := netOf(rows); got != want {
		t.Errorf("%s: rows add up to %d, want %d: %+v", what, got, want, rows)
	}
}

// entrySeq is the integer sequence of an entry, the number its display
// number formats.
func entrySeq(t *testing.T, b arBook, entryID string) int {
	t.Helper()
	seq := reload(t, b.app, "books_journal_entries", entryID).GetInt("sequence")
	if seq == 0 {
		t.Fatalf("entry %s has no sequence", entryID)
	}
	return seq
}

func arLineOf(t *testing.T, b arBook, entryID string) *core.Record {
	t.Helper()
	line, err := b.app.FindFirstRecordByFilter("books_journal_lines", "entry = {:e} && account = {:a}",
		dbx.Params{"e": entryID, "a": b.receivable.Id})
	if err != nil {
		t.Fatalf("no Accounts receivable line of entry %s: %v", entryID, err)
	}
	return line
}

func TestReceivableItemsShape(t *testing.T) {
	b := newARBook(t)
	col, err := b.app.FindCollectionByNameOrId(receivableItemsCollection)
	if err != nil {
		t.Fatalf("find %s: %v", receivableItemsCollection, err)
	}
	if col.Type != core.CollectionTypeBase {
		t.Errorf("type = %q, want base", col.Type)
	}
	for rule, got := range map[string]*string{"list": col.ListRule, "view": col.ViewRule} {
		if got == nil || *got != booksReadRule {
			t.Errorf("%s rule = %v, want the Books READ rule", rule, got)
		}
	}
	for rule, got := range map[string]*string{"create": col.CreateRule, "update": col.UpdateRule, "delete": col.DeleteRule} {
		if got != nil {
			t.Errorf("%s rule = %q, want nil (only Books writes the rows)", rule, *got)
		}
	}
	want := map[string]string{
		"source":   core.FieldTypeSelect,
		"customer": core.FieldTypeRelation, "entry": core.FieldTypeRelation,
		"debit": core.FieldTypeNumber, "credit": core.FieldTypeNumber,
		"date": core.FieldTypeText, "currency": core.FieldTypeText, "item": core.FieldTypeText,
		"item_kind": core.FieldTypeText, "item_number": core.FieldTypeText, "due_date": core.FieldTypeText,
		"item_seq": core.FieldTypeNumber, "settled": core.FieldTypeText,
	}
	for field, typ := range want {
		f := col.Fields.GetByName(field)
		if f == nil {
			t.Errorf("no %s field", field)
			continue
		}
		if f.Type() != typ {
			t.Errorf("%s type = %q, want %q", field, f.Type(), typ)
		}
	}
	indexes := strings.Join(col.Indexes, "\n")
	for _, index := range []string{
		"idx_books_receivable_items_entry", "idx_books_receivable_items_item",
		"idx_books_receivable_items_customer", "idx_books_receivable_items_settled",
	} {
		if !strings.Contains(indexes, index) {
			t.Errorf("no index %s; indexes:\n%s", index, indexes)
		}
	}

	// The table replaced the two views: a new database has neither, and
	// Register declares neither to the change signal.
	gone := []string{"books_receivable_lines", "books_receivable_applications"}
	for _, name := range gone {
		if _, err := b.app.FindCollectionByNameOrId(name); err == nil {
			t.Errorf("the view %s still exists", name)
		}
	}
	changesignal.ResetForTesting()
	app, _ := newRegisteredApp(t)
	if err := changesignal.CheckViews(app); err != nil {
		t.Fatalf("CheckViews on an app wired by Register: %v", err)
	}
	for _, name := range gone {
		if sources, ok := changesignal.RegisteredViews()[name]; ok {
			t.Errorf("Register still registers the view %s over %v", name, sources)
		}
	}
}

func TestReceivableLinesInvoice(t *testing.T) {
	b := newARBook(t)
	c := b.docs.customer
	inv := arInvoice(t, b, c, "2026-08-04", "2026-09-03", 100000)
	draft, err := newInvoice(b.app, c, map[string]any{"date": "2026-08-05", "due_date": "2026-09-04"})
	if err != nil {
		t.Fatalf("save a draft invoice: %v", err)
	}
	mkInvoiceLine(t, b.app, draft, 0, item(b.docs.service, 1, 20000, false))

	entryID := inv.GetString("entry")
	line := arLineOf(t, b, entryID)
	rows := arRows(t, b.app, receivableSourceLine)
	got := oneRow(t, "the invoice's rows", ofEntry(rows, entryID))
	want := arRow{
		id: line.Id, customer: c.Id, entry: entryID, date: "2026-08-04", currency: "USD",
		debit: 100000, credit: 0,
		item: inv.Id, kind: "invoice", number: inv.GetString("number"), due: "2026-09-03",
		seq: entrySeq(t, b, entryID),
	}
	if got != want {
		t.Errorf("the invoice's row =\n%+v\nwant\n%+v", got, want)
	}
	if n := len(ofItem(rows, draft.Id)); n != 0 {
		t.Errorf("a draft invoice gives %d rows, want 0", n)
	}
	income := entryLineOn(t, b.app, entryID, b.income)
	if n := len(rowsWhere(rows, func(r arRow) bool { return r.id == income.Id })); n != 0 {
		t.Errorf("the invoice's income line gives %d rows, want 0", n)
	}
}

// A payment of invoices on two receivable accounts has one credit line per
// account: only the last one carries the payment's credited, so the payment's
// item is its unapplied part once.
func TestReceivableLinesPaymentAcrossTwoAccounts(t *testing.T) {
	b := newARBook(t)
	c := b.docs.customer
	onOld := arInvoice(t, b, c, "2026-08-04", "2026-09-03", 10000)
	mkNumberedAccount(t, b.app, "Trade receivables", "1001", "accounts_receivable", "accounts_receivable")
	onNew := arInvoice(t, b, c, "2026-08-05", "2026-09-04", 15000)
	p := arPayment(t, b, c, "2026-09-10", 30000, map[string]int{onOld.Id: 10000, onNew.Id: 15000})

	rows := arRows(t, b.app, receivableSourceLine)
	own := ofEntry(rows, p.GetString("entry"))
	if len(own) != 2 {
		t.Fatalf("the payment's entry gives %d lines rows, want 2: %+v", len(own), own)
	}
	credit := 0
	for _, r := range own {
		if r.item != p.Id || r.debit != 0 {
			t.Errorf("row %+v, want a credit on the payment's item", r)
		}
		credit += r.credit
	}
	if credit != 5000 {
		t.Errorf("the payment's lines rows credit %d, want its credited 5000 once", credit)
	}
	nets := map[string]int{}
	for _, r := range append(rows, arRows(t, b.app, receivableSourceApplication)...) {
		nets[r.item] += r.net()
	}
	if nets[onOld.Id] != 0 || nets[onNew.Id] != 0 || nets[p.Id] != -5000 {
		t.Errorf("open items: old invoice %d, new invoice %d, payment %d; want 0, 0 and -5000", nets[onOld.Id], nets[onNew.Id], nets[p.Id])
	}
	requireNoDrift(t, b.app)
}

func TestReceivableLinesPayment(t *testing.T) {
	b := newARBook(t)
	c := b.docs.customer
	inv := arInvoice(t, b, c, "2026-08-04", "2026-09-03", 100000)
	p := arPayment(t, b, c, "2026-09-10", 70000, map[string]int{inv.Id: 55000})

	lines := arRows(t, b.app, receivableSourceLine)
	apps := arRows(t, b.app, receivableSourceApplication)
	own := oneRow(t, "the payment's lines rows", ofEntry(lines, p.GetString("entry")))
	if want := (arRow{
		id: arLineOf(t, b, p.GetString("entry")).Id, customer: c.Id, entry: p.GetString("entry"),
		date: "2026-09-10", currency: "USD", debit: 0, credit: 15000,
		item: p.Id, kind: "payment", number: p.GetString("number"), due: "2026-09-10",
		seq: entrySeq(t, b, p.GetString("entry")),
	}); own != want {
		t.Errorf("the payment's lines row =\n%+v\nwant\n%+v (credit is its credited)", own, want)
	}
	application, err := b.app.FindFirstRecordByFilter("books_payment_applications", "payment = {:p}", dbx.Params{"p": p.Id})
	if err != nil {
		t.Fatalf("find the application: %v", err)
	}
	invoiceRow := oneRow(t, "the invoice's lines rows", ofEntry(lines, inv.GetString("entry")))
	applied := oneRow(t, "the applications rows", apps)
	if want := (arRow{
		id: application.Id, customer: c.Id, entry: p.GetString("entry"), date: "2026-09-10",
		currency: p.GetString("currency"), debit: 0, credit: 55000,
		item: inv.Id, kind: "invoice", number: invoiceRow.number, due: "2026-09-03",
		seq: entrySeq(t, b, inv.GetString("entry")),
	}); applied != want {
		t.Errorf("the application's row =\n%+v\nwant\n%+v", applied, want)
	}

	t.Run("applied in full", func(t *testing.T) {
		b := newARBook(t)
		inv := arInvoice(t, b, b.docs.customer, "2026-08-04", "2026-09-03", 40000)
		p := arPayment(t, b, b.docs.customer, "2026-09-10", 40000, map[string]int{inv.Id: 40000})
		own := oneRow(t, "the payment's lines rows", ofEntry(arRows(t, b.app, receivableSourceLine), p.GetString("entry")))
		if own.credit != 0 || own.debit != 0 {
			t.Errorf("a payment applied in full: debit %d credit %d, want 0 and 0", own.debit, own.credit)
		}
	})

	t.Run("applied to no invoice", func(t *testing.T) {
		b := newARBook(t)
		p := arPayment(t, b, b.docs.customer, "2026-09-10", 25000, nil)
		own := oneRow(t, "the payment's lines rows", ofEntry(arRows(t, b.app, receivableSourceLine), p.GetString("entry")))
		if own.credit != 25000 || own.item != p.Id {
			t.Errorf("a payment applied to no invoice: credit %d item %q, want 25000 and the payment", own.credit, own.item)
		}
		if n := len(arRows(t, b.app, receivableSourceApplication)); n != 0 {
			t.Errorf("a payment applied to no invoice gives %d applications rows, want 0", n)
		}
	})

	t.Run("a draft", func(t *testing.T) {
		b := newARBook(t)
		inv := arInvoice(t, b, b.docs.customer, "2026-08-04", "2026-09-03", 40000)
		draft := b.docs.mkPayment(t, map[string]any{"date": "2026-09-10", "amount": 30000})
		arApply(t, b, draft, map[string]int{inv.Id: 30000})
		lines := arRows(t, b.app, receivableSourceLine)
		if n := len(ofItem(lines, draft.Id)); n != 0 {
			t.Errorf("a draft payment gives %d lines rows, want 0", n)
		}
		if n := len(arRows(t, b.app, receivableSourceApplication)); n != 0 {
			t.Errorf("a draft payment gives %d applications rows, want 0", n)
		}
	})
}

func TestReceivableLinesCreditMemo(t *testing.T) {
	b := newARBook(t)
	memo := arCreditMemo(t, b, b.docs.customer, "2026-10-20", 63500)
	got := oneRow(t, "the credit memo's rows", ofEntry(arRows(t, b.app, receivableSourceLine), memo.GetString("entry")))
	if got.credit != 63500 || got.debit != 0 || got.item != memo.Id || got.kind != "credit_memo" ||
		got.number != memo.GetString("number") || got.seq != entrySeq(t, b, memo.GetString("entry")) || got.due != "2026-10-20" {
		t.Errorf("the credit memo's row = %+v, want credit 63500, item the memo, kind credit_memo, number %q (sequence %d), due 2026-10-20",
			got, memo.GetString("number"), entrySeq(t, b, memo.GetString("entry")))
	}
}

func TestReceivableLinesJournal(t *testing.T) {
	b := newARBook(t)
	arJournalPrefix(t, b)
	c := b.docs.customer

	one := postJournal(t, b.app, "", "2026-09-01", "A/R adjustment",
		jnLine{account: b.receivable, debit: 31000, position: 0, customer: c.Id},
		jnLine{account: b.income, credit: 31000, position: 1})
	none := postJournal(t, b.app, "", "2026-09-02", "A/R with no customer",
		jnLine{account: b.receivable, debit: 12000, position: 0},
		jnLine{account: b.income, credit: 12000, position: 1})
	two := postJournal(t, b.app, "", "2026-09-03", "Two A/R lines",
		jnLine{account: b.receivable, debit: 5000, position: 0, customer: c.Id},
		jnLine{account: b.receivable, debit: 7000, position: 1, customer: c.Id},
		jnLine{account: b.income, credit: 12000, position: 2})

	rows := arRows(t, b.app, receivableSourceLine)
	got := oneRow(t, "the manual entry's rows", ofEntry(rows, one.Id))
	line := arLineOf(t, b, one.Id)
	if got.item != line.Id || got.kind != "entry" || got.number != one.GetString("number") ||
		!strings.HasPrefix(got.number, "JE-") || got.seq != entrySeq(t, b, one.Id) ||
		got.due != "2026-09-01" || got.customer != c.Id || got.debit != 31000 {
		t.Errorf("the manual entry's row = %+v, want item the line %s, kind entry, number %q (JE-), sequence %d, due 2026-09-01, the customer, debit 31000",
			got, line.Id, one.GetString("number"), entrySeq(t, b, one.Id))
	}
	blank := oneRow(t, "the no-customer entry's rows", ofEntry(rows, none.Id))
	if blank.customer != "" || blank.debit != 12000 {
		t.Errorf("the no-customer row = %+v, want a blank customer and debit 12000", blank)
	}
	pair := ofEntry(rows, two.Id)
	if len(pair) != 2 || pair[0].item == pair[1].item {
		t.Fatalf("two Accounts receivable lines of one entry = %+v, want two rows with two items", pair)
	}
	for _, r := range pair {
		if r.item != r.id {
			t.Errorf("row %s item = %q, want the line's own id", r.id, r.item)
		}
	}

	for _, e := range []*core.Record{one, two} {
		if err := setStatus(b.app, e.Id, statusVoid, b.docs.users.admin.Id); err != nil {
			t.Fatalf("void entry %s: %v", e.GetString("number"), err)
		}
	}
	rows = arRows(t, b.app, receivableSourceLine)
	revOne := findReversal(t, b.app, one.Id)
	requireOneItem(t, "the voided entry and its reversal",
		append(ofEntry(rows, one.Id), ofEntry(rows, revOne.Id)...), line.Id, 0)
	revTwo := findReversal(t, b.app, two.Id)
	both := append(ofEntry(rows, two.Id), ofEntry(rows, revTwo.Id)...)
	if len(both) != 4 {
		t.Fatalf("the voided two-line entry and its reversal give %d rows, want 4: %+v", len(both), both)
	}
	for _, original := range pair {
		requireOneItem(t, "line "+original.id+" and its reversal line", ofItem(both, original.id), original.id, 0)
		if n := len(ofItem(both, original.id)); n != 2 {
			t.Errorf("line %s: %d rows carry its item after the void, want 2 (it and its reversal)", original.id, n)
		}
	}
}

func TestReceivableLinesVoids(t *testing.T) {
	t.Run("a voided invoice", func(t *testing.T) {
		b := newARBook(t)
		inv := arInvoice(t, b, b.docs.customer, "2026-08-04", "2026-09-03", 40000)
		if err := voidInvoiceAs(b.app, inv.Id, b.docs.users.admin.Id); err != nil {
			t.Fatalf("void the invoice: %v", err)
		}
		rev := findReversal(t, b.app, inv.GetString("entry"))
		rows := arRows(t, b.app, receivableSourceLine)
		both := append(ofEntry(rows, inv.GetString("entry")), ofEntry(rows, rev.Id)...)
		if len(both) != 2 {
			t.Fatalf("the invoice and its reversal give %d rows, want 2: %+v", len(both), both)
		}
		requireOneItem(t, "the invoice and its reversal", both, inv.Id, 0)
		if both[0].due != "2026-09-03" {
			t.Errorf("due day = %q, want the invoice's 2026-09-03 (the reversal ages with what it reverses)", both[0].due)
		}
	})

	t.Run("a voided payment", func(t *testing.T) {
		b := newARBook(t)
		inv := arInvoice(t, b, b.docs.customer, "2026-08-04", "2026-09-03", 40000)
		p := arPayment(t, b, b.docs.customer, "2026-09-10", 30000, map[string]int{inv.Id: 30000})
		if err := voidPaymentAs(b.app, p.Id, b.docs.users.admin.Id); err != nil {
			t.Fatalf("void the payment: %v", err)
		}
		if n := len(ofEntry(arRows(t, b.app, receivableSourceApplication), p.GetString("entry"))); n != 0 {
			t.Errorf("a voided payment gives %d applications rows, want 0", n)
		}
		rev := findReversal(t, b.app, p.GetString("entry"))
		rows := arRows(t, b.app, receivableSourceLine)
		own := oneRow(t, "the voided payment's own row", ofEntry(rows, p.GetString("entry")))
		if own.credit != 30000 {
			t.Errorf("the voided payment's own row credits %d, want the whole amount 30000", own.credit)
		}
		requireOneItem(t, "the payment and its reversal", append([]arRow{own}, ofEntry(rows, rev.Id)...), p.Id, 0)
		requireOneItem(t, "the invoice after the void", ofItem(allRows(t, b.app), inv.Id), inv.Id, 40000)
	})

	t.Run("a corrected payment", func(t *testing.T) {
		b := newARBook(t)
		actor := b.docs.users.bookkeeper.Id
		first := arInvoice(t, b, b.docs.customer, "2026-08-04", "2026-09-03", 30000)
		second := arInvoice(t, b, b.docs.customer, "2026-08-05", "2026-09-04", 40000)
		original := arPayment(t, b, b.docs.customer, "2026-09-10", 70000,
			map[string]int{first.Id: 30000, second.Id: 25000})
		draft := b.docs.mkPayment(t, map[string]any{"replaces": original.Id, "date": "2026-09-10", "amount": 70000})
		arApply(t, b, draft, map[string]int{first.Id: 30000, second.Id: 30000})
		corrected := mustPostPayment(t, b.app, draft.Id, actor)
		if corrected.GetInt("credited") != 10000 {
			t.Fatalf("the correction credits %d, want 10000", corrected.GetInt("credited"))
		}

		rows := allRows(t, b.app)
		requireOneItem(t, "the replaced payment", ofItem(rows, original.Id), original.Id, 0)
		requireOneItem(t, "the correction", ofItem(rows, draft.Id), draft.Id, -10000)
		requireOneItem(t, "invoice 1", ofItem(rows, first.Id), first.Id, 0)
		requireOneItem(t, "invoice 2", ofItem(rows, second.Id), second.Id, 10000)
	})

	t.Run("a corrected invoice with an applied payment", func(t *testing.T) {
		b := newARBook(t)
		inv := arInvoice(t, b, b.docs.customer, "2026-11-04", "2026-12-04", 50000)
		arPayment(t, b, b.docs.customer, "2026-11-10", 30000, map[string]int{inv.Id: 30000})
		draft := b.docs.correctionOf(t, inv, b.docs.customer, 45000)
		mustPostInvoice(t, b.app, draft.Id, b.docs.users.bookkeeper.Id)

		rows := allRows(t, b.app)
		requireOneItem(t, "the replaced invoice", ofItem(rows, inv.Id), inv.Id, 0)
		requireOneItem(t, "the correction", ofItem(rows, draft.Id), draft.Id, 15000)
	})
}

func TestReceivableItemsTieToPartyBalances(t *testing.T) {
	b := newARBook(t)
	customers := arTieBook(t, b)

	rows := allRows(t, b.app)
	balances := partyBalances(t, b.app)
	for _, c := range customers {
		got := netOf(rowsWhere(rows, func(r arRow) bool { return r.customer == c.Id }))
		if want, ok := balances[c.Id]; !ok || got != want {
			t.Errorf("%s: the views add up to %d, want its books_party_balances balance %d (found %v)",
				c.GetString("display_name"), got, want, ok)
		}
	}

	lines, err := b.app.FindAllRecords("books_journal_lines", dbx.HashExp{"account": b.receivable.Id, "posted": true})
	if err != nil {
		t.Fatalf("read the Accounts receivable lines: %v", err)
	}
	ledger := 0
	for _, l := range lines {
		ledger += l.GetInt("debit") - l.GetInt("credit")
	}
	if got := netOf(rows); got != ledger {
		t.Errorf("every row of both views adds up to %d, want the net of every posted Accounts receivable line %d", got, ledger)
	}
}

// arTieBook posts the book the tie tests read (TestReceivableItemsTieToPartyBalances
// and TestARAgingTies): every kind of item, void and correction over three
// customers (a family of two) and a line with no customer. It returns
// Harborview, Northwind Traders and its sub-customer the Portland store.
func arTieBook(t *testing.T, b arBook) []*core.Record {
	t.Helper()
	arJournalPrefix(t, b)
	actor := b.docs.users.bookkeeper.Id
	harbor := b.docs.customer
	northwind := mkCustomer(t, b.app, "Northwind Traders", "")
	portland := mkCustomer(t, b.app, "Northwind Portland store", northwind.Id)

	// Harborview: a part payment with a credit, a credit memo, a paid invoice,
	// a voided invoice and a voided two-line manual entry.
	partPaid := arInvoice(t, b, harbor, "2026-08-04", "2026-09-03", 100000)
	arPayment(t, b, harbor, "2026-09-10", 70000, map[string]int{partPaid.Id: 55000})
	arCreditMemo(t, b, harbor, "2026-10-20", 63500)
	paid := arInvoice(t, b, harbor, "2026-08-10", "2026-09-09", 20000)
	arPayment(t, b, harbor, "2026-09-12", 20000, map[string]int{paid.Id: 20000})
	voided := arInvoice(t, b, harbor, "2026-08-12", "2026-09-11", 30000)
	if err := voidInvoiceAs(b.app, voided.Id, b.docs.users.admin.Id); err != nil {
		t.Fatalf("void the invoice: %v", err)
	}
	twoLines := postJournal(t, b.app, "", "2026-09-03", "Two A/R lines",
		jnLine{account: b.receivable, debit: 5000, position: 0, customer: harbor.Id},
		jnLine{account: b.receivable, debit: 7000, position: 1, customer: harbor.Id},
		jnLine{account: b.income, credit: 12000, position: 2})
	if err := setStatus(b.app, twoLines.Id, statusVoid, b.docs.users.admin.Id); err != nil {
		t.Fatalf("void the entry: %v", err)
	}

	// Northwind Traders: a voided payment and a manual entry.
	open := arInvoice(t, b, northwind, "2026-08-04", "2026-09-03", 40000)
	voidedPayment := arPayment(t, b, northwind, "2026-09-10", 40000, map[string]int{open.Id: 25000})
	if err := voidPaymentAs(b.app, voidedPayment.Id, b.docs.users.admin.Id); err != nil {
		t.Fatalf("void the payment: %v", err)
	}
	postJournal(t, b.app, "", "2026-09-01", "A/R adjustment",
		jnLine{account: b.receivable, debit: 31000, position: 0, customer: northwind.Id},
		jnLine{account: b.income, credit: 31000, position: 1})

	// The Portland store (a sub-customer): a corrected payment and a corrected
	// invoice that has an applied payment.
	e := arInvoice(t, b, portland, "2026-08-04", "2026-09-03", 30000)
	f := arInvoice(t, b, portland, "2026-08-05", "2026-09-04", 40000)
	original := arPayment(t, b, portland, "2026-09-10", 70000, map[string]int{e.Id: 30000, f.Id: 25000})
	correction := b.docs.mkPayment(t, map[string]any{
		"customer": portland.Id, "replaces": original.Id, "date": "2026-09-10", "amount": 70000,
	})
	arApply(t, b, correction, map[string]int{e.Id: 30000, f.Id: 30000})
	mustPostPayment(t, b.app, correction.Id, actor)
	g := arInvoice(t, b, portland, "2026-11-04", "2026-12-04", 50000)
	arPayment(t, b, portland, "2026-11-10", 20000, map[string]int{g.Id: 20000})
	mustPostInvoice(t, b.app, b.docs.correctionOf(t, g, portland, 60000).Id, actor)

	// A line with no customer.
	postJournal(t, b.app, "", "2026-09-02", "A/R with no customer",
		jnLine{account: b.receivable, debit: 12000, position: 0},
		jnLine{account: b.income, credit: 12000, position: 1})
	return []*core.Record{harbor, northwind, portland}
}

func TestReceivableItemsAccess(t *testing.T) {
	b := newARBook(t)
	inv := arInvoice(t, b, b.docs.customer, "2026-08-04", "2026-09-03", 100000)
	arPayment(t, b, b.docs.customer, "2026-09-10", 70000, map[string]int{inv.Id: 55000})

	rows := "/api/collections/" + receivableItemsCollection + "/records"
	lines := rows + "?filter=(source='" + receivableSourceLine + "')"
	apps := rows + "?filter=(source='" + receivableSourceApplication + "')"
	reader, none := tokenFor(t, b.reader), tokenFor(t, b.none)
	apiSeq(t, b.app,
		apiReq{method: http.MethodGet, url: lines, token: reader, want: http.StatusOK, content: []string{`"totalItems":2`}},
		apiReq{method: http.MethodGet, url: apps, token: reader, want: http.StatusOK, content: []string{`"totalItems":1`}},
		apiReq{method: http.MethodGet, url: lines, token: none, want: http.StatusOK, content: []string{`"totalItems":0`}},
		apiReq{method: http.MethodGet, url: apps, token: none, want: http.StatusOK, content: []string{`"totalItems":0`}},
		apiReq{method: http.MethodGet, url: rows, token: none, want: http.StatusOK, content: []string{`"totalItems":0`}},
	)
}

// arEngineSpec is the engine pin of spec §4 Engine reach: the stored rows
// grouped on a text column, with a group label that reads min of two text
// fields.
func arEngineSpec() *reports.Spec {
	kindLabel := op("case",
		op("eq", op("min", fld("item_kind")), lit("invoice")), lit("Invoice"),
		op("eq", op("min", fld("item_kind")), lit("payment")), lit("Payment"),
		op("eq", op("min", fld("item_kind")), lit("credit_memo")), lit("Credit memo"),
		lit("Journal entry"),
	)
	return &reports.Spec{
		Version: reports.CurrentVersion,
		Source:  "books.receivable_items",
		Columns: []reports.Column{
			{ID: "net", Label: "Net", Formula: op("sum", op("sub", fld("debit"), fld("credit")))},
			{ID: "due", Label: "Due date", Formula: op("min", fld("due_date"))},
			{ID: "itemKey", Label: "Item", Hidden: true, Path: reports.Path{{Field: "item"}}},
		},
		Groups: []reports.Group{
			{ID: "byItem", Col: "itemKey", Label: op("concat", kindLabel, lit(" "), op("min", fld("item_number")))},
		},
	}
}

func TestReceivableItemsEngine(t *testing.T) {
	b := newARBook(t)
	arJournalPrefix(t, b)
	if err := reports.CheckSources(b.app); err != nil {
		t.Fatalf("CheckSources: %v", err)
	}
	if reason, refused := reports.Refused(b.app)["books.receivable_items"]; refused {
		t.Fatalf("books.receivable_items refused: %s", reason)
	}
	accepted := slices.ContainsFunc(reports.Sources(b.app), func(s reports.Source) bool { return s.Key == "books.receivable_items" })
	if !accepted {
		t.Fatal("source books.receivable_items is not registered and accepted")
	}

	c := b.docs.customer
	inv := arInvoice(t, b, c, "2026-08-04", "2026-09-03", 100000)
	p := arPayment(t, b, c, "2026-09-10", 70000, map[string]int{inv.Id: 55000})
	memo := arCreditMemo(t, b, c, "2026-10-20", 63500)
	je := postJournal(t, b.app, "", "2026-09-01", "A/R adjustment",
		jnLine{account: b.receivable, debit: 31000, position: 0, customer: c.Id},
		jnLine{account: b.income, credit: 31000, position: 1})

	spec, info, err := reports.Load(mustJSON(arEngineSpec()))
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	if err := reports.Validate(b.app, spec); err != nil {
		t.Fatalf("Validate: %v", err)
	}
	run := func(user *core.Record) *reports.Result {
		t.Helper()
		res, err := reports.Run(context.Background(), b.app, reports.Request{Spec: spec, Loaded: info, Auth: user})
		if err != nil {
			t.Fatalf("Run: %v", err)
		}
		return res
	}

	res := run(b.reader)
	type item struct {
		net int64
		due string
	}
	got := map[string]item{}
	groups := 0
	for _, r := range res.Rows {
		if r.Kind != reports.KindGroup {
			continue
		}
		groups++
		net, _ := moneyCell(t, r, "net")
		got[r.Label] = item{net: net, due: fmt.Sprint(r.Cells["due"])}
	}
	want := map[string]item{
		"Invoice " + inv.GetString("number"):      {net: 45000, due: "2026-09-03"},
		"Payment " + p.GetString("number"):        {net: -15000, due: "2026-09-10"},
		"Credit memo " + memo.GetString("number"): {net: -63500, due: "2026-10-20"},
		"Journal entry " + je.GetString("number"): {net: 31000, due: "2026-09-01"},
	}
	// Counted from the rows, not the map: the part-paid invoice's lines row and its
	// applications row share an item, so they must be ONE group row, and two rows with
	// one label would collapse into one map entry.
	if groups != 4 {
		t.Errorf("group rows = %d, want 4 (one per item; the part-paid invoice is one row)", groups)
	}
	if len(got) != len(want) {
		t.Errorf("group rows = %+v, want one per item: %+v", got, want)
	}
	for label, w := range want {
		if g, ok := got[label]; !ok || g != w {
			t.Errorf("group row %q = %+v (found %v), want %+v", label, g, ok, w)
		}
	}
	if !strings.HasPrefix(je.GetString("number"), "JE-") {
		t.Errorf("the entry number %q is not the JE- form", je.GetString("number"))
	}
	// The run reads the stored table: its topic is the one a refresh touches.
	for _, topic := range []string{"collection/books_receivable_items"} {
		if !slices.Contains(res.Topics, topic) {
			t.Errorf("topics = %v, want %s", res.Topics, topic)
		}
	}

	for _, r := range run(b.none).Rows {
		if r.Kind == reports.KindGroup {
			t.Errorf("a user with Books level none sees group row %q", r.Label)
		}
	}
}

// A correction stays on the receivable account its original is open on: the
// payments it takes over credited that account.
func TestInvoiceCorrection_KeepsTheReceivableOfItsOriginal(t *testing.T) {
	b := newARBook(t)
	c := b.docs.customer
	original := arInvoice(t, b, c, "2026-08-04", "2026-09-03", 10000)
	arPayment(t, b, c, "2026-08-10", 10000, map[string]int{original.Id: 10000})
	mkNumberedAccount(t, b.app, "Trade receivables", "1001", "accounts_receivable", "accounts_receivable")

	draft, err := newInvoice(b.app, c, map[string]any{"date": "2026-08-04", "due_date": "2026-09-03", "replaces": original.Id})
	if err != nil {
		t.Fatalf("save the correction draft: %v", err)
	}
	mkInvoiceLine(t, b.app, draft, 0, item(b.docs.service, 1, 10000, false))
	corrected := mustPostInvoice(t, b.app, draft.Id, b.docs.users.bookkeeper.Id)

	if line := entryLineOn(t, b.app, corrected.GetString("entry"), b.receivable); line.GetInt("debit") != 10000 {
		t.Errorf("the correction debits %d on the original's receivable, want 10000", line.GetInt("debit"))
	}
	requireInvoiceBalance(t, b.app, corrected, 0)
	requireNoDrift(t, b.app)
}

// A credit memo that names an invoice credits the receivable account that
// invoice is open on, so applying it leaves no balance on either account.
func TestCreditMemo_CreditsTheReceivableOfItsInvoice(t *testing.T) {
	b := newARBook(t)
	c := b.docs.customer
	inv := arInvoice(t, b, c, "2026-08-04", "2026-09-03", 10000)
	mkNumberedAccount(t, b.app, "Trade receivables", "1001", "accounts_receivable", "accounts_receivable")

	memo, err := saveNew(b.app, "books_credit_memos", map[string]any{
		"customer": c.Id, "status": "draft", "date": "2026-08-06", "invoice": inv.Id,
	})
	if err != nil {
		t.Fatalf("save a draft credit memo: %v", err)
	}
	mkCreditMemoLine(t, b.app, memo, 0, item(b.docs.service, 1, 10000, false))
	posted := mustPostCreditMemo(t, b.app, memo.Id, b.docs.users.bookkeeper.Id)

	if line := entryLineOn(t, b.app, posted.GetString("entry"), b.receivable); line.GetInt("credit") != 10000 {
		t.Errorf("the memo credits %d on its invoice's receivable, want 10000", line.GetInt("credit"))
	}
	requireNoDrift(t, b.app)
}

// Voiding the reversal of an entry reopens the entry's own item, with its
// number and its age, not an item of the reversal.
func TestReceivableLinesVoidedReversalReopensTheOriginalItem(t *testing.T) {
	b := newARBook(t)
	original := arCharge(t, b, "2026-06-01", b.docs.customer, 10000)
	rev := mustPost(t, b.app, reversalDraft(t, b.app, original, "2026-08-01").Id, "")
	if err := setStatus(b.app, rev.Id, statusVoid, ""); err != nil {
		t.Fatalf("void the reversal: %v", err)
	}

	item := arLineOf(t, b, original.Id).Id
	rows := arRows(t, b.app, receivableSourceLine)
	nets := map[string]int{}
	for _, r := range rows {
		nets[r.item] += r.net()
		if r.item != item || r.number != original.GetString("number") || r.due != "2026-06-01" {
			t.Errorf("row %+v, want the original's item %s, number %s and due day 2026-06-01", r, item, original.GetString("number"))
		}
	}
	if len(rows) != 3 || nets[item] != 10000 {
		t.Errorf("%d rows, the original item at %d cents; want 3 rows and 10000: %v", len(rows), nets[item], nets)
	}
	requireNoDrift(t, b.app)
}

// Two lines of one entry at the same position are two items: the void of the
// entry closes each of them.
func TestReceivableLinesVoidClosesLinesAtTheSamePosition(t *testing.T) {
	b := newARBook(t)
	c := b.docs.customer.Id
	entry := postJournal(t, b.app, "", "2026-09-01", "manual adjustment",
		jnLine{account: b.receivable, debit: 5000, position: 0, customer: c},
		jnLine{account: b.receivable, debit: 7000, position: 0, customer: c},
		jnLine{account: b.income, credit: 12000, position: 1})
	if err := setStatus(b.app, entry.Id, statusVoid, b.docs.users.admin.Id); err != nil {
		t.Fatalf("void the entry: %v", err)
	}
	nets := map[string]int{}
	for _, row := range arRows(t, b.app, receivableSourceLine) {
		nets[row.item] += row.net()
	}
	if len(nets) != 2 {
		t.Errorf("%d items, want the 2 lines: %v", len(nets), nets)
	}
	for id, net := range nets {
		if net != 0 {
			t.Errorf("the voided entry leaves item %s open at %d cents", id, net)
		}
	}
	requireNoDrift(t, b.app)
}
