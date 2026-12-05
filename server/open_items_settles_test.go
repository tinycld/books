package books

import (
	"reflect"
	"testing"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

// A journal entry line that settles another line (spec 13.1.6) is a row of
// the settled line's item: it carries that line's id as item, the number and
// sequence of that line's entry, and that entry's date as due day. A void
// reversal of the settling entry is a row of the same item.

// arSettlePair posts T (an A/R debit of 17500 for customer on 2026-07-19) and
// S (an A/R credit of 17500 for customer on 2026-08-09 that settles T's A/R
// line). It returns T, S and T's A/R line.
func arSettlePair(t *testing.T, b arBook, customer *core.Record) (*core.Record, *core.Record, *core.Record) {
	t.Helper()
	target := arCharge(t, b, "2026-07-19", customer, 17500)
	line := arLineOf(t, b, target.Id)
	settler := arSettle(t, b, "2026-08-09", customer, line, 17500)
	return target, settler, line
}

// arSettle posts a manual entry dated day: an A/R credit of cents for customer
// that settles line, debited to income.
func arSettle(t *testing.T, b arBook, day string, customer, line *core.Record, cents int) *core.Record {
	t.Helper()
	return postJournal(t, b.app, "", day, "A/R settle",
		jnLine{account: b.receivable, credit: cents, position: 0, customer: customer.Id, settles: line.Id},
		jnLine{account: b.income, debit: cents, position: 1})
}

func TestReceivableSettles_PairSettles(t *testing.T) {
	b := newARBook(t)
	c := b.docs.customer
	target, settler, line := arSettlePair(t, b, c)
	targetEntry := reload(t, b.app, "books_journal_entries", target.Id)

	rows := arRows(t, b.app, receivableSourceLine)
	got := oneRow(t, "the settling entry's rows", ofEntry(rows, settler.Id))
	want := arRow{
		id: arLineOf(t, b, settler.Id).Id, customer: c.Id, entry: settler.Id, date: "2026-08-09", currency: "USD",
		debit: 0, credit: 17500,
		item: line.Id, kind: "entry", number: targetEntry.GetString("number"), due: "2026-07-19",
		seq: entrySeq(t, b, target.Id),
	}
	if got != want {
		t.Errorf("the settling row =\n%+v\nwant\n%+v", got, want)
	}
	requireOneItem(t, "the settled item", ofItem(rows, line.Id), line.Id, 0)
	if n := len(ofItem(rows, line.Id)); n != 2 {
		t.Errorf("the settled item has %d rows, want 2 (T and S)", n)
	}
	if day := settledOf(t, b.app, line.Id); day != "2026-08-09" {
		t.Errorf("the settled item has settled %q, want 2026-08-09", day)
	}
	requireNoReceivableDrift(t, b.app)
}

func TestReceivableSettles_TwoLinesSettleOne(t *testing.T) {
	b := newARBook(t)
	c := b.docs.customer
	target := arCharge(t, b, "2026-07-19", c, 30000)
	line := arLineOf(t, b, target.Id)

	arSettle(t, b, "2026-08-01", c, line, 10000)
	requireNoReceivableDrift(t, b.app)
	rows := ofItem(arRows(t, b.app, receivableSourceLine), line.Id)
	requireOneItem(t, "after S1", rows, line.Id, 20000)
	if day := settledOf(t, b.app, line.Id); day != receivableOpen {
		t.Errorf("after S1 the item has settled %q, want open %s", day, receivableOpen)
	}

	arSettle(t, b, "2026-08-09", c, line, 20000)
	requireNoReceivableDrift(t, b.app)
	rows = ofItem(arRows(t, b.app, receivableSourceLine), line.Id)
	requireOneItem(t, "after S2", rows, line.Id, 0)
	if len(rows) != 3 {
		t.Errorf("after S2 the item has %d rows, want 3", len(rows))
	}
	if day := settledOf(t, b.app, line.Id); day != "2026-08-09" {
		t.Errorf("after S2 the item has settled %q, want 2026-08-09", day)
	}
}

func TestReceivableSettles_VoidOfTheSettler(t *testing.T) {
	b := newARBook(t)
	c := b.docs.customer
	target, settler, line := arSettlePair(t, b, c)
	if err := setStatus(b.app, settler.Id, statusVoid, b.docs.users.admin.Id); err != nil {
		t.Fatalf("void the settling entry: %v", err)
	}
	rev := findReversal(t, b.app, settler.Id)
	rows := ofItem(arRows(t, b.app, receivableSourceLine), line.Id)
	if len(rows) != 3 {
		t.Fatalf("the item has %d rows after the void, want 3 (T, S and the reversal's line): %+v", len(rows), rows)
	}
	requireOneItem(t, "the item after the void", rows, line.Id, 17500)
	revRow := oneRow(t, "the reversal's row", ofEntry(rows, rev.Id))
	number := reload(t, b.app, "books_journal_entries", target.Id).GetString("number")
	if revRow.number != number || revRow.due != "2026-07-19" || revRow.seq != entrySeq(t, b, target.Id) {
		t.Errorf("the reversal's row = %+v, want T's number %q, sequence and due day 2026-07-19", revRow, number)
	}
	if day := settledOf(t, b.app, line.Id); day != receivableOpen {
		t.Errorf("the item after the void has settled %q, want open %s", day, receivableOpen)
	}
	requireNoReceivableDrift(t, b.app)
}

func TestReceivableSettles_SettlerDatedBeforeItsTarget(t *testing.T) {
	b := newARBook(t)
	c := b.docs.customer
	target := arCharge(t, b, "2026-08-09", c, 17500)
	line := arLineOf(t, b, target.Id)
	settler := arSettle(t, b, "2026-07-19", c, line, 17500)

	rows := arRows(t, b.app, receivableSourceLine)
	got := oneRow(t, "the settling entry's rows", ofEntry(rows, settler.Id))
	if got.item != line.Id || got.due != "2026-08-09" {
		t.Errorf("the settling row = %+v, want item %s and due day 2026-08-09", got, line.Id)
	}
	if day := settledOf(t, b.app, line.Id); day != "2026-08-09" {
		t.Errorf("the item has settled %q, want the later day 2026-08-09", day)
	}
	requireNoReceivableDrift(t, b.app)
}

func TestReceivableSettles_RebuildGivesTheSameRows(t *testing.T) {
	b := newARBook(t)
	c := b.docs.customer
	arSettlePair(t, b, c)

	part := arCharge(t, b, "2026-07-20", c, 30000)
	arSettle(t, b, "2026-08-01", c, arLineOf(t, b, part.Id), 10000)

	voided := arCharge(t, b, "2026-07-21", c, 9000)
	settler := arSettle(t, b, "2026-08-02", c, arLineOf(t, b, voided.Id), 9000)
	if err := setStatus(b.app, settler.Id, statusVoid, b.docs.users.admin.Id); err != nil {
		t.Fatalf("void the settling entry: %v", err)
	}

	before := storedRows(t, b.app)
	if err := b.app.RunInTransaction(receivableItems.rebuild); err != nil {
		t.Fatalf("rebuild the receivable rows: %v", err)
	}
	after := storedRows(t, b.app)
	if !reflect.DeepEqual(before, after) {
		t.Errorf("the rebuild changed the rows:\nbefore %+v\nafter  %+v", before, after)
	}
	requireNoReceivableDrift(t, b.app)
}

func TestPayableSettles_PairAndVoid(t *testing.T) {
	b := newAPBook(t)
	v := apVendor(t, b, "Harbor Freight Logistics")
	target := apJournal(t, b, "2026-07-19", v, 0, 8000)
	line := apLineOf(t, b, target.Id)
	settler := postJournal(t, b.app, "", "2026-08-09", "A/P settle",
		jnLine{account: b.payable, debit: 8000, position: 0, vendor: v.Id, settles: line.Id},
		jnLine{account: b.expense, credit: 8000, position: 1})
	requireNoPayableDrift(t, b.app)

	number, seq := apEntry(t, b, target.Id)
	got := apOne(t, "the settling entry's rows", apOfEntry(apRows(t, b.app, ""), settler.Id))
	if got.item != line.Id || got.number != number || got.seq != seq || got.due != "2026-07-19" || got.kind != "entry" {
		t.Errorf("the settling row = %+v, want item %s, number %q, sequence %d, due 2026-07-19, kind entry", got, line.Id, number, seq)
	}
	if day := apSettledOf(t, b.app, line.Id); day != "2026-08-09" {
		t.Errorf("the settled item has settled %q, want 2026-08-09", day)
	}

	if err := setStatus(b.app, settler.Id, statusVoid, b.users.admin.Id); err != nil {
		t.Fatalf("void the settling entry: %v", err)
	}
	requireNoPayableDrift(t, b.app)
	item := apOfItem(apRows(t, b.app, ""), line.Id)
	if len(item) != 3 {
		t.Errorf("the item has %d rows after the void, want 3: %+v", len(item), item)
	}
	if owed := apOwed(item); owed != 8000 {
		t.Errorf("the item owes %d after the void, want 8000", owed)
	}
	if day := apSettledOf(t, b.app, line.Id); day != openItemDay {
		t.Errorf("the item after the void has settled %q, want open %s", day, openItemDay)
	}
}

func TestARAgingHidesASettledPair(t *testing.T) {
	b := newARBook(t)
	c := b.docs.customer
	_, settler, line := arSettlePair(t, b, c)
	settlingLine := arLineOf(t, b, settler.Id)

	res, openRow := b.openCustomer(t, map[string]any{"asOf": "2026-08-01"}, c)
	if v, _ := agedCell(t, requireItemRow(t, res, line.Id), "total"); v != 17500 {
		t.Errorf("as of 2026-08-01 T's item has %d, want 17500", v)
	}
	if r, ok := arItemRow(res, settlingLine.Id); ok {
		t.Errorf("as of 2026-08-01 there is an item row %q for the settling line", r.Label)
	}
	if n := len(arItemsOf(t, res, openRow)); n != 1 {
		t.Errorf("as of 2026-08-01 the customer has %d item rows, want 1", n)
	}

	// A party with nothing open has no row (see the paid-in-full customer of
	// the A/R Aging tests). The customer's key from the open run is opened on
	// the later day, so an item row that leaked there would show.
	closed := b.runOpen(t, map[string]any{"asOf": "2026-08-09"}, openRow.GroupKey)
	if r, ok := cbGroupRow(closed, 2, c.Id); ok {
		t.Errorf("as of 2026-08-09 the customer has a row %q, want none", r.Label)
	}
	for _, id := range []string{line.Id, settlingLine.Id} {
		if r, ok := arItemRow(closed, id); ok {
			t.Errorf("as of 2026-08-09 there is an item row %q for %s", r.Label, id)
		}
	}
}

func TestAPAgingHidesASettledPair(t *testing.T) {
	b := newAPBook(t)
	v := apVendor(t, b, "Harbor Freight Logistics")
	target := apJournal(t, b, "2026-07-19", v, 0, 8000)
	line := apLineOf(t, b, target.Id)
	settler := postJournal(t, b.app, "", "2026-08-09", "A/P settle",
		jnLine{account: b.payable, debit: 8000, position: 0, vendor: v.Id, settles: line.Id},
		jnLine{account: b.expense, credit: 8000, position: 1})
	settlingLine := apLineOf(t, b, settler.Id)

	res, openRow := apOpenVendor(t, b, map[string]any{"asOf": "2026-08-01"}, v)
	if owed, _ := agedCell(t, apRequireItemRow(t, res, line.Id), "total"); owed != 8000 {
		t.Errorf("as of 2026-08-01 T's item has %d, want 8000", owed)
	}
	if r, ok := apItemRow(res, settlingLine.Id); ok {
		t.Errorf("as of 2026-08-01 there is an item row %q for the settling line", r.Label)
	}
	if n := len(apItemsOf(t, res, openRow)); n != 1 {
		t.Errorf("as of 2026-08-01 the vendor has %d item rows, want 1", n)
	}

	// A party with nothing open has no row. The vendor's key from the open run
	// is opened on the later day, so an item row that leaked there would show.
	closed := apRunOpen(t, b, map[string]any{"asOf": "2026-08-09"}, openRow.GroupKey)
	if r, ok := cbGroupRow(closed, 1, v.Id); ok {
		t.Errorf("as of 2026-08-09 the vendor has a row %q, want none", r.Label)
	}
	for _, id := range []string{line.Id, settlingLine.Id} {
		if r, ok := apItemRow(closed, id); ok {
			t.Errorf("as of 2026-08-09 there is an item row %q for %s", r.Label, id)
		}
	}
}

func TestStatementOpenItemsHidesASettledPair(t *testing.T) {
	b := newARBook(t)
	c := b.docs.customer
	arSettlePair(t, b, c)
	extra := arCharge(t, b, "2026-08-01", c, 5000)
	extraLine := arLineOf(t, b, extra.Id)

	res := runStatementSpec(t, b.app, b.reader, statementOpenItemsSpec(), map[string]any{
		"asOf": "2026-08-09", "customers": []string{c.Id},
	})
	row, items := stItems(t, res, c)
	if len(items) != 1 {
		t.Fatalf("the customer's items = %q, want only the 5000 line", labelsOf(items))
	}
	if own, _ := items[0].GroupKey[1].(string); own != extraLine.Id || stMoney(t, items[0], "total") != 5000 {
		t.Errorf("the customer's item = %q (key %v, total %d), want the 5000 line %s", items[0].Label, items[0].GroupKey, stMoney(t, items[0], "total"), extraLine.Id)
	}
	if total := stMoney(t, row, "total"); total != 5000 {
		t.Errorf("the customer's total = %d, want 5000", total)
	}
}
