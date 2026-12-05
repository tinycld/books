package books

import (
	"testing"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/dbx"

	"tinycld.org/core/rlstest"
)

const reversesLineMigration = "2100000050_add_books_journal_line_reverses_line.js"

// A book written before reverses_line: an entry with two receivable lines at
// one position, its reversal, and the reversal of that reversal. The backfill
// gives each reversal line the line of the first entry it stands for, and
// pairs the two lines at one position with two different lines.
func TestReversesLine_Backfill(t *testing.T) {
	app, after := appBeforeMigration(t, reversesLineMigration)
	// No guards are bound: the rows are saved as posted, by hand.
	receivable := mkNumberedAccount(t, app, "Accounts receivable", "1100", "accounts_receivable", "accounts_receivable")
	income := mkNumberedAccount(t, app, "Consulting Income", "4000", "income", "service_income")
	sequence := 0
	entry := func(id, date, reverses string) {
		sequence++
		saveRecord(t, app, "books_journal_entries", map[string]any{
			"id": id, "date": date, "status": "posted", "doc_type": "journal", "origin": "manual",
			"currency": "USD", "total": 12000, "reverses": reverses, "number": id[:4], "sequence": sequence,
		})
	}
	line := func(id, entryID string, account *core.Record, debit, credit, position int) {
		saveRecord(t, app, "books_journal_lines", map[string]any{
			"id": id, "entry": entryID, "account": account.Id, "debit": debit, "credit": credit,
			"position": position, "currency": "USD", "posted": true, "date": "2026-06-01", "memo": "adjustment",
		})
	}
	entry("orig00000000001", "2026-06-01", "")
	line("orig000000line1", "orig00000000001", receivable, 5000, 0, 0)
	line("orig000000line2", "orig00000000001", receivable, 7000, 0, 0)
	line("orig000000line3", "orig00000000001", income, 0, 12000, 1)
	entry("rev100000000001", "2026-08-01", "orig00000000001")
	line("rev1000000line1", "rev100000000001", receivable, 0, 7000, 0)
	line("rev1000000line2", "rev100000000001", receivable, 0, 5000, 0)
	line("rev1000000line3", "rev100000000001", income, 12000, 0, 1)
	entry("rev200000000001", "2026-08-02", "rev100000000001")
	line("rev2000000line1", "rev200000000001", receivable, 5000, 0, 0)
	line("rev2000000line2", "rev200000000001", receivable, 7000, 0, 0)
	line("rev2000000line3", "rev200000000001", income, 0, 12000, 1)
	entry("lone00000000001", "2026-06-02", "")
	line("lone000000line1", "lone00000000001", receivable, 100, 0, 0)

	rlstest.Apply(t, app, after)

	want := map[string]string{
		"orig000000line1": "", "orig000000line2": "", "orig000000line3": "", "lone000000line1": "",
		"rev1000000line1": "orig000000line2", "rev1000000line2": "orig000000line1", "rev1000000line3": "orig000000line3",
		"rev2000000line1": "orig000000line1", "rev2000000line2": "orig000000line2", "rev2000000line3": "orig000000line3",
	}
	lines, err := app.FindAllRecords("books_journal_lines")
	if err != nil {
		t.Fatal(err)
	}
	if len(lines) != len(want) {
		t.Fatalf("%d lines, want %d", len(lines), len(want))
	}
	for _, l := range lines {
		if got := l.GetString("reverses_line"); got != want[l.Id] {
			t.Errorf("line %s reverses_line = %q, want %q", l.Id, got, want[l.Id])
		}
	}
}

// Stored rows written before reverses_line can carry the item of the wrong
// line. The start-up repair rebuilds them once and then leaves them alone.
func TestRepairReversalItems_RebuildsStaleRowsOnce(t *testing.T) {
	b := newARBook(t)
	original := arCharge(t, b, "2026-06-01", b.docs.customer, 10000)
	rev := mustPost(t, b.app, reversalDraft(t, b.app, original, "2026-08-01").Id, "")
	revLine := arLineOf(t, b, rev.Id)

	if rebuilt, err := receivableItems.repairReversalItems(b.app); err != nil || rebuilt {
		t.Fatalf("a right book: rebuilt %v, err %v; want no rebuild", rebuilt, err)
	}
	// The item the lookup by position could give: the reversal's own line.
	if _, err := b.app.DB().NewQuery("UPDATE books_receivable_items SET item = id WHERE id = {:id}").
		Bind(dbx.Params{"id": revLine.Id}).Execute(); err != nil {
		t.Fatal(err)
	}
	if rebuilt, err := receivableItems.repairReversalItems(b.app); err != nil || !rebuilt {
		t.Fatalf("a stale row: rebuilt %v, err %v; want a rebuild", rebuilt, err)
	}
	requireNoDrift(t, b.app)
	if rebuilt, err := payableItems.repairReversalItems(b.app); err != nil || rebuilt {
		t.Fatalf("payables with no reversal: rebuilt %v, err %v; want no rebuild", rebuilt, err)
	}
}
