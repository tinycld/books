package books

import (
	"database/sql"
	"errors"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/dbx"

	"tinycld.org/core/coreserver"
)

// The refusal texts of the settles check. They are written out here, not read
// from the consts, so a change of wording fails this file too.
const (
	wantSettlesEntryKind  = "Only a line of a journal entry can settle another line."
	wantSettlesNoParty    = "Line %d: a line that settles another line needs a customer on Accounts receivable, or a vendor on Accounts payable."
	wantSettlesAccount    = "Line %d: only a line on Accounts receivable or Accounts payable can settle another line."
	wantSettlesMissing    = "Line %d: the line it settles does not exist."
	wantSettlesOwnEntry   = "Line %d: a line cannot settle a line of its own entry."
	wantSettlesNotPosted  = "Line %d: the line it settles is not in a posted entry."
	wantSettlesTargetKind = "Line %d: the line it settles must be a line of a journal entry that settles no other line."
	wantSettlesParty      = "Line %d: it must be on the same kind of account and name the same customer or vendor as the line it settles."
	wantSettlesSide       = "Line %d: a debit settles a credit, and a credit settles a debit."
	wantSettlesOver       = "Line %d: the lines of this entry settle %s of entry %s, and only %s is open."
	wantVoidSettled       = "%s has a line that entry %s settles. Void entry %s first."
)

func TestSettlesMigration(t *testing.T) {
	app := newBooksApp(t)
	col, err := app.FindCollectionByNameOrId("books_journal_lines")
	if err != nil {
		t.Fatalf("find books_journal_lines: %v", err)
	}
	field, ok := col.Fields.GetByName("settles").(*core.TextField)
	if !ok {
		t.Fatalf("books_journal_lines.settles is %T, want *core.TextField", col.Fields.GetByName("settles"))
	}
	if field.Required || field.Max != 15 || field.Pattern != "^[a-z0-9]{15}$" {
		t.Errorf("settles = required %v, max %d, pattern %q; want optional, max 15, pattern ^[a-z0-9]{15}$",
			field.Required, field.Max, field.Pattern)
	}
	for value, valid := range map[string]bool{"": true, "booksettlelin02": true, "Booksettlelin02": false, "short": false} {
		if err := field.ValidatePlainValue(value); (err == nil) != valid {
			t.Errorf("settles %q: validation error %v, want valid %v", value, err, valid)
		}
	}
	var sqlText string
	err = app.DB().NewQuery("SELECT sql FROM sqlite_master WHERE type = 'index' AND name = 'idx_books_jlines_settles'").Row(&sqlText)
	if err != nil {
		t.Fatalf("index idx_books_jlines_settles: %v; want it present", err)
	}
	want := "CREATE INDEX idx_books_jlines_settles ON books_journal_lines (settles) WHERE settles != ''"
	if normalized := strings.Join(strings.Fields(strings.ReplaceAll(sqlText, "`", "")), " "); normalized != want {
		t.Errorf("index idx_books_jlines_settles = %q, want %q", normalized, want)
	}
}

func TestSettlesMigration_DownRemovesFieldAndIndex(t *testing.T) {
	const file = "2100000052_add_books_journal_line_settles.js"
	dir := t.TempDir()
	raw, err := os.ReadFile(filepath.Join("..", "pb-migrations", file))
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, file), raw, 0o600); err != nil {
		t.Fatal(err)
	}
	incoming, err := coreserver.LoadIncomingMigrations(dir, false, nil)
	if err != nil {
		t.Fatalf("load the migration: %v", err)
	}
	m, ok := incoming.Resolve(file)
	if !ok || m.Down == nil {
		t.Fatalf("migration %s: found %v, has down %v", file, ok, m != nil && m.Down != nil)
	}

	app := newBooksApp(t)
	if err := m.Down(app); err != nil {
		t.Fatalf("down: %v", err)
	}

	col, err := app.FindCollectionByNameOrId("books_journal_lines")
	if err != nil {
		t.Fatalf("find books_journal_lines: %v", err)
	}
	if col.Fields.GetByName("settles") != nil {
		t.Error("the settles field is still on books_journal_lines after the down migration")
	}
	var name string
	err = app.DB().NewQuery("SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'idx_books_jlines_settles'").Row(&name)
	if !errors.Is(err, sql.ErrNoRows) {
		t.Errorf("index idx_books_jlines_settles: name %q, err %v; want it gone", name, err)
	}
}

// settleBook is an A/R book with the posted target entry T (2026-07-19: line 1
// A/R debit 17500 for customer C, line 2 income credit 17500).
type settleBook struct {
	arBook
	c, d  *core.Record
	t     *core.Record
	tLine *core.Record
}

const (
	settleLineID = "booksettlelin01"
	settleTarget = "booksettlelin02"
)

func newSettleBook(t *testing.T) settleBook {
	t.Helper()
	b := newARBook(t)
	c := b.docs.customer
	tgt := postJournal(t, b.app, "", "2026-07-19", "Target",
		jnLine{id: settleTarget, account: b.receivable, debit: 17500, position: 0, customer: c.Id},
		jnLine{account: b.income, credit: 17500, position: 1})
	return settleBook{
		arBook: b, c: c, d: mkCustomer(t, b.app, "Other Customer", ""),
		t: tgt, tLine: reload(t, b.app, "books_journal_lines", settleTarget),
	}
}

// settler saves the A/R settling draft: line 1 A/R credit 17500 for customer,
// settling target; line 2 income debit.
func (s settleBook) settler(t *testing.T, customer string, target string) *core.Record {
	t.Helper()
	return saveJournalDraft(t, s.app, "", "2026-08-09", "Payment",
		jnLine{id: settleLineID, account: s.receivable, credit: 17500, position: 0, customer: customer, settles: target},
		jnLine{account: s.income, debit: 17500, position: 1})
}

func (s settleBook) wantRefused(t *testing.T, entry *core.Record, want string) {
	t.Helper()
	err := setStatus(s.app, entry.Id, statusPosted, "")
	got := apiErrorOf(t, err).Message
	if !sameText(got, want) {
		t.Errorf("post refusal = %q, want %q", got, want)
	}
	if status := reload(t, s.app, "books_journal_entries", entry.Id).GetString("status"); status != statusDraft {
		t.Errorf("entry status after the refusal = %q, want draft", status)
	}
}

func TestCheckSettles_Posts(t *testing.T) {
	t.Run("A/R", func(t *testing.T) {
		s := newSettleBook(t)
		draft := s.settler(t, s.c.Id, s.tLine.Id)
		mustPost(t, s.app, draft.Id, "")
		line := reload(t, s.app, "books_journal_lines", settleLineID)
		if got := line.GetString("settles"); got != s.tLine.Id {
			t.Errorf("stored settles = %q, want %q", got, s.tLine.Id)
		}
	})
	t.Run("A/P", func(t *testing.T) {
		b := newAPBook(t)
		v := apVendor(t, b, "Supplier")
		target := postJournal(t, b.app, "", "2026-07-19", "Bill",
			jnLine{id: settleTarget, account: b.payable, credit: 8000, position: 0, vendor: v.Id},
			jnLine{account: b.expense, debit: 8000, position: 1})
		draft := saveJournalDraft(t, b.app, "", "2026-08-09", "Pay",
			jnLine{id: settleLineID, account: b.payable, debit: 8000, position: 0, vendor: v.Id, settles: settleTarget},
			jnLine{account: b.expense, credit: 8000, position: 1})
		mustPost(t, b.app, draft.Id, "")
		if got := reload(t, b.app, "books_journal_lines", settleLineID).GetString("settles"); got != settleTarget {
			t.Errorf("stored settles = %q, want %q (target entry %s)", got, settleTarget, target.Id)
		}
	})
	t.Run("no settles", func(t *testing.T) {
		s := newSettleBook(t)
		draft := s.settler(t, s.c.Id, "")
		mustPost(t, s.app, draft.Id, "")
	})
}

func TestCheckSettles_Refusals(t *testing.T) {
	t.Run("not on A/R or A/P", func(t *testing.T) {
		s := newSettleBook(t)
		draft := saveJournalDraft(t, s.app, "", "2026-08-09", "Payment",
			jnLine{account: s.receivable, credit: 17500, position: 0, customer: s.c.Id},
			jnLine{account: s.income, debit: 17500, position: 1, settles: s.tLine.Id})
		s.wantRefused(t, draft, fmt.Sprintf(wantSettlesAccount, 2))
	})
	t.Run("no party", func(t *testing.T) {
		s := newSettleBook(t)
		s.wantRefused(t, s.settler(t, "", s.tLine.Id), fmt.Sprintf(wantSettlesNoParty, 1))
	})
	t.Run("own entry", func(t *testing.T) {
		s := newSettleBook(t)
		draft := saveJournalDraft(t, s.app, "", "2026-08-09", "Both",
			jnLine{id: settleLineID, account: s.receivable, debit: 5000, position: 0, customer: s.c.Id},
			jnLine{account: s.receivable, credit: 5000, position: 1, customer: s.c.Id, settles: settleLineID})
		s.wantRefused(t, draft, fmt.Sprintf(wantSettlesOwnEntry, 2))
	})
	t.Run("target a draft", func(t *testing.T) {
		s := newSettleBook(t)
		saveJournalDraft(t, s.app, "", "2026-07-20", "Other draft",
			jnLine{id: "booksettlelin03", account: s.receivable, debit: 100, position: 0, customer: s.c.Id},
			jnLine{account: s.income, credit: 100, position: 1})
		s.wantRefused(t, s.settler(t, s.c.Id, "booksettlelin03"), fmt.Sprintf(wantSettlesNotPosted, 1))
	})
	t.Run("target voided", func(t *testing.T) {
		s := newSettleBook(t)
		draft := s.settler(t, s.c.Id, s.tLine.Id)
		voidEntryAs(t, s.app, s.t.Id, "")
		s.wantRefused(t, draft, fmt.Sprintf(wantSettlesNotPosted, 1))
	})
	t.Run("target of a document", func(t *testing.T) {
		s := newSettleBook(t)
		inv := arInvoice(t, s.arBook, s.c, "2026-07-20", "2026-08-20", 17500)
		target := lineOn(t, s.app, inv.GetString("entry"), s.receivable)
		s.wantRefused(t, s.settler(t, s.c.Id, target.Id), fmt.Sprintf(wantSettlesTargetKind, 1))
	})
	t.Run("target of a reversal", func(t *testing.T) {
		s := newSettleBook(t)
		other := postJournal(t, s.app, "", "2026-07-21", "To void",
			jnLine{account: s.receivable, debit: 900, position: 0, customer: s.c.Id},
			jnLine{account: s.income, credit: 900, position: 1})
		voidEntryAs(t, s.app, other.Id, "")
		target := lineOn(t, s.app, findReversal(t, s.app, other.Id).Id, s.receivable)
		s.wantRefused(t, s.settler(t, s.c.Id, target.Id), fmt.Sprintf(wantSettlesTargetKind, 1))
	})
	t.Run("target settles a line", func(t *testing.T) {
		s := newSettleBook(t)
		first := s.settler(t, s.c.Id, s.tLine.Id)
		mustPost(t, s.app, first.Id, "")
		draft := saveJournalDraft(t, s.app, "", "2026-08-10", "Settles a settler",
			jnLine{account: s.receivable, debit: 17500, position: 0, customer: s.c.Id, settles: settleLineID},
			jnLine{account: s.income, credit: 17500, position: 1})
		s.wantRefused(t, draft, fmt.Sprintf(wantSettlesTargetKind, 1))
	})
	t.Run("other customer", func(t *testing.T) {
		s := newSettleBook(t)
		s.wantRefused(t, s.settler(t, s.d.Id, s.tLine.Id), fmt.Sprintf(wantSettlesParty, 1))
	})
	t.Run("other kind of account", func(t *testing.T) {
		s := newSettleBook(t)
		payable := mkNumberedAccount(t, s.app, "Accounts Payable", "2000", "accounts_payable", "accounts_payable")
		postJournal(t, s.app, "", "2026-07-22", "A/P naming a customer",
			jnLine{id: "booksettlelin04", account: payable, credit: 8000, position: 0, customer: s.c.Id},
			jnLine{account: s.income, debit: 8000, position: 1})
		draft := saveJournalDraft(t, s.app, "", "2026-08-09", "Payment",
			jnLine{account: s.receivable, debit: 8000, position: 0, customer: s.c.Id, settles: "booksettlelin04"},
			jnLine{account: s.income, credit: 8000, position: 1})
		s.wantRefused(t, draft, fmt.Sprintf(wantSettlesParty, 1))
	})
	t.Run("same side", func(t *testing.T) {
		s := newSettleBook(t)
		draft := saveJournalDraft(t, s.app, "", "2026-08-09", "Same side",
			jnLine{account: s.receivable, debit: 17500, position: 0, customer: s.c.Id, settles: s.tLine.Id},
			jnLine{account: s.income, credit: 17500, position: 1})
		s.wantRefused(t, draft, fmt.Sprintf(wantSettlesSide, 1))
	})
	// settles is a text field: the save keeps an id of no record, and the post
	// refuses it.
	t.Run("target missing at post", func(t *testing.T) {
		s := newSettleBook(t)
		s.wantRefused(t, s.settler(t, s.c.Id, "booksnosuchlin1"), fmt.Sprintf(wantSettlesMissing, 1))
	})
}

func TestCheckSettles_DirectCases(t *testing.T) {
	s := newSettleBook(t)
	entries, err := s.app.FindCollectionByNameOrId("books_journal_entries")
	if err != nil {
		t.Fatal(err)
	}
	lineCol, err := s.app.FindCollectionByNameOrId("books_journal_lines")
	if err != nil {
		t.Fatal(err)
	}
	newEntry := func(docType, reverses string) *core.Record {
		e := core.NewRecord(entries)
		e.Id = "booksentrydirec"
		e.Set("doc_type", docType)
		e.Set("reverses", reverses)
		return e
	}
	newLine := func(settles string) *core.Record {
		l := core.NewRecord(lineCol)
		l.Set("account", s.receivable.Id)
		l.Set("customer", s.c.Id)
		l.Set("credit", 100)
		l.Set("settles", settles)
		return l
	}
	cases := []struct {
		name  string
		entry *core.Record
		line  *core.Record
		want  string
	}{
		{"not a journal entry", newEntry("transfer", ""), newLine(s.tLine.Id), wantSettlesEntryKind},
		{"a reversal", newEntry(docTypeJournal, s.t.Id), newLine(s.tLine.Id), wantSettlesEntryKind},
		{"target missing", newEntry(docTypeJournal, ""), newLine("booksnosuchlin1"), fmt.Sprintf(wantSettlesMissing, 1)},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			err := s.app.RunInTransaction(func(tx core.App) error {
				return checkSettles(tx, tc.entry, []*core.Record{tc.line})
			})
			got := apiErrorOf(t, err).Message
			if !sameText(got, tc.want) {
				t.Errorf("refusal = %q, want %q", got, tc.want)
			}
		})
	}
}

// payDraft saves an A/R draft dated 2026-08-09 with one A/R credit for C per
// amount, each settling target, and one income debit of their sum.
func (s settleBook) payDraft(t *testing.T, target string, cents ...int) *core.Record {
	t.Helper()
	lines := make([]jnLine, 0, len(cents)+1)
	sum := 0
	for i, c := range cents {
		lines = append(lines, jnLine{account: s.receivable, credit: c, position: i, customer: s.c.Id, settles: target})
		sum += c
	}
	lines = append(lines, jnLine{account: s.income, debit: sum, position: len(cents)})
	return saveJournalDraft(t, s.app, "", "2026-08-09", "Payment", lines...)
}

// overText is the over-bound refusal for line n that settles sum of the entry
// of record target, with open cents open.
func overText(t *testing.T, app core.App, target *core.Record, n, sum, open int) string {
	t.Helper()
	number := reload(t, app, "books_journal_entries", target.Id).GetString("number")
	return fmt.Sprintf(wantSettlesOver, n, formatMinor(sum), number, formatMinor(open))
}

// voidSettledText is the refusal of the void of target, whose line the entry
// settler settles.
func voidSettledText(t *testing.T, app core.App, target, settler *core.Record) string {
	t.Helper()
	number := reload(t, app, "books_journal_entries", settler.Id).GetString("number")
	return fmt.Sprintf(wantVoidSettled, entryName(reload(t, app, "books_journal_entries", target.Id)), number, number)
}

// apSettlePair is an A/P book with the posted target (2026-07-19: line
// settleTarget A/P credit 8000 for a vendor) and that vendor.
func apSettlePair(t *testing.T) (apBook, *core.Record, *core.Record) {
	t.Helper()
	b := newAPBook(t)
	v := apVendor(t, b, "Supplier")
	target := postJournal(t, b.app, "", "2026-07-19", "Bill",
		jnLine{id: settleTarget, account: b.payable, credit: 8000, position: 0, vendor: v.Id},
		jnLine{account: b.expense, debit: 8000, position: 1})
	return b, v, target
}

func TestCheckSettles_Over(t *testing.T) {
	t.Run("one line", func(t *testing.T) {
		s := newSettleBook(t)
		s.wantRefused(t, s.payDraft(t, s.tLine.Id, 20000), overText(t, s.app, s.t, 1, 20000, 17500))
	})
	t.Run("a second entry", func(t *testing.T) {
		s := newSettleBook(t)
		mustPost(t, s.app, s.payDraft(t, s.tLine.Id, 10000).Id, "")
		s.wantRefused(t, s.payDraft(t, s.tLine.Id, 10000), overText(t, s.app, s.t, 1, 10000, 7500))
		mustPost(t, s.app, s.payDraft(t, s.tLine.Id, 7500).Id, "")
	})
	t.Run("two lines of one entry", func(t *testing.T) {
		s := newSettleBook(t)
		s.wantRefused(t, s.payDraft(t, s.tLine.Id, 10000, 10000), overText(t, s.app, s.t, 1, 20000, 17500))
		mustPost(t, s.app, s.payDraft(t, s.tLine.Id, 10000, 7500).Id, "")
	})
	t.Run("after a void", func(t *testing.T) {
		s := newSettleBook(t)
		first := mustPost(t, s.app, s.payDraft(t, s.tLine.Id, 17500).Id, "")
		voidEntryAs(t, s.app, first.Id, "")
		mustPost(t, s.app, s.payDraft(t, s.tLine.Id, 17500).Id, "")
		requireNoReceivableDrift(t, s.app)
	})
	t.Run("after a reversal of the target", func(t *testing.T) {
		s := newSettleBook(t)
		mustPost(t, s.app, reversalDraft(t, s.app, s.t, "2026-08-01").Id, "")
		s.wantRefused(t, s.payDraft(t, s.tLine.Id, 17500), overText(t, s.app, s.t, 1, 17500, 0))
	})
	t.Run("A/P", func(t *testing.T) {
		b, v, target := apSettlePair(t)
		draft := saveJournalDraft(t, b.app, "", "2026-08-09", "Pay",
			jnLine{account: b.payable, debit: 9000, position: 0, vendor: v.Id, settles: settleTarget},
			jnLine{account: b.expense, credit: 9000, position: 1})
		err := setStatus(b.app, draft.Id, statusPosted, "")
		want := overText(t, b.app, target, 1, 9000, 8000)
		if got := apiErrorOf(t, err).Message; !sameText(got, want) {
			t.Errorf("post refusal = %q, want %q", got, want)
		}
	})
}

func TestVoidOfASettledEntry(t *testing.T) {
	t.Run("refused", func(t *testing.T) {
		s := newSettleBook(t)
		settler := mustPost(t, s.app, s.settler(t, s.c.Id, s.tLine.Id).Id, "")
		err := setStatus(s.app, s.t.Id, statusVoid, "")
		want := voidSettledText(t, s.app, s.t, settler)
		if got := apiErrorOf(t, err).Message; !sameText(got, want) {
			t.Errorf("void refusal = %q, want %q", got, want)
		}
		requireStillPosted(t, s.app, s.t.Id)
		requireNoReceivableDrift(t, s.app)
	})
	t.Run("after the settler's void", func(t *testing.T) {
		s := newSettleBook(t)
		settler := mustPost(t, s.app, s.settler(t, s.c.Id, s.tLine.Id).Id, "")
		voidEntryAs(t, s.app, settler.Id, "")
		voidEntryAs(t, s.app, s.t.Id, "")
		rows := ofItem(arRows(t, s.app, receivableSourceLine), s.tLine.Id)
		if got := netOf(rows); got != 0 {
			t.Errorf("the item's rows add up to %d, want 0: %+v", got, rows)
		}
		requireNoReceivableDrift(t, s.app)
	})
	t.Run("a draft does not hold it", func(t *testing.T) {
		s := newSettleBook(t)
		draft := s.settler(t, s.c.Id, s.tLine.Id)
		voidEntryAs(t, s.app, s.t.Id, "")
		s.wantRefused(t, draft, fmt.Sprintf(wantSettlesNotPosted, 1))
	})
	t.Run("an edit", func(t *testing.T) {
		s := newSettleBook(t)
		settler := mustPost(t, s.app, s.settler(t, s.c.Id, s.tLine.Id).Id, "")
		correction := saveRecord(t, s.app, "books_journal_entries", map[string]any{
			"date": "2026-07-19", "status": "draft", "doc_type": "journal", "origin": "manual",
			"currency": "USD", "replaces": s.t.Id,
		})
		saveRecord(t, s.app, "books_journal_lines", map[string]any{
			"entry": correction.Id, "account": s.receivable.Id, "debit": 18000, "position": 0, "customer": s.c.Id, "currency": "USD",
		})
		saveRecord(t, s.app, "books_journal_lines", map[string]any{
			"entry": correction.Id, "account": s.income.Id, "credit": 18000, "position": 1, "currency": "USD",
		})
		err := setStatus(s.app, correction.Id, statusPosted, "")
		want := voidSettledText(t, s.app, s.t, settler)
		if got := apiErrorOf(t, err).Message; !sameText(got, want) {
			t.Errorf("edit refusal = %q, want %q", got, want)
		}
		requireStillPosted(t, s.app, s.t.Id)
		requireNoReceivableDrift(t, s.app)
	})
	t.Run("the settler", func(t *testing.T) {
		s := newSettleBook(t)
		settler := mustPost(t, s.app, s.settler(t, s.c.Id, s.tLine.Id).Id, "")
		voidEntryAs(t, s.app, settler.Id, "")
		rows := ofItem(arRows(t, s.app, receivableSourceLine), s.tLine.Id)
		if got := netOf(rows); got != 17500 {
			t.Errorf("the item's rows add up to %d, want 17500: %+v", got, rows)
		}
		if day := settledOf(t, s.app, s.tLine.Id); day != receivableOpen {
			t.Errorf("the item has settled %q, want open %s", day, receivableOpen)
		}
		requireNoReceivableDrift(t, s.app)
	})
	t.Run("A/P", func(t *testing.T) {
		b, v, target := apSettlePair(t)
		settler := postJournal(t, b.app, "", "2026-08-09", "Pay",
			jnLine{account: b.payable, debit: 8000, position: 0, vendor: v.Id, settles: settleTarget},
			jnLine{account: b.expense, credit: 8000, position: 1})
		err := setStatus(b.app, target.Id, statusVoid, "")
		want := voidSettledText(t, b.app, target, settler)
		if got := apiErrorOf(t, err).Message; !sameText(got, want) {
			t.Errorf("void refusal = %q, want %q", got, want)
		}
		requireStillPosted(t, b.app, target.Id)
		requireNoPayableDrift(t, b.app)
	})
}

func TestSettledByQueryUsesItsIndex(t *testing.T) {
	app := newBooksApp(t)
	plan := planOf(t, app, settledByQuery, dbx.Params{"entry": "booksnosuchent1"})
	seeks := false
	for _, step := range plan {
		if strings.HasPrefix(step, "SEARCH") && strings.Contains(step, "idx_books_jlines_settles") {
			seeks = true
		}
		for _, alias := range []string{"SCAN t", "SCAN s", "SCAN books_journal_lines"} {
			if (step == alias || strings.HasPrefix(step, alias+" ")) && !strings.Contains(step, "INDEX") {
				t.Errorf("plan step %q scans books_journal_lines with no index; plan %q", step, plan)
			}
		}
	}
	if !seeks {
		t.Errorf("no SEARCH step uses idx_books_jlines_settles (the index is on books_journal_lines only); plan %q", plan)
	}
}

// A relation to books_journal_lines makes PocketBase look up `settles = ?` for
// each deleted line (third_party/pocketbase/core/record_model.go,
// cascadeRecordDelete), and no index serves that lookup under statistics.
// settles is a text field so that a line delete looks nothing up.
func TestSettles_ALineDeleteNamesNoSettles(t *testing.T) {
	env := newLedgerEnv(t)
	entry := env.sale(t, "2026-05-10", 100)
	line := mustLines(t, env.app, entry.Id)[0]
	_, statements := statementsOf(t, env.app, apiReq{
		method: http.MethodDelete, url: "/api/collections/books_journal_lines/records/" + line.Id,
		token: tokenFor(t, env.users.bookkeeper), want: http.StatusNoContent,
	})
	if len(statements) == 0 {
		t.Fatal("the delete ran no statements; the recorder saw nothing")
	}
	for _, statement := range statements {
		if strings.Contains(statement, "settles") {
			t.Errorf("a line delete ran a statement that names settles: %s", statement)
		}
	}
}

// PocketBase's daily cron runs PRAGMA optimize (third_party/pocketbase/core/
// base.go, __pbDBOptimize__), which can write sqlite_stat1 in production, so
// settledByQuery is read under the recorded L statistics and under a book with
// many settled lines. A stale "0 0" row gives the reading-(a) plan in a book
// with many settled lines, and its cost depends only on the number of settled
// lines.
func TestSettledByQueryUsesItsIndexUnderLStatistics(t *testing.T) {
	app := newBooksApp(t)
	var indexSQL string
	if err := app.DB().NewQuery("SELECT sql FROM sqlite_master WHERE name = 'idx_books_jlines_settles'").Row(&indexSQL); err != nil {
		t.Fatalf("read idx_books_jlines_settles: %v", err)
	}
	if !strings.Contains(indexSQL, "WHERE settles != ''") {
		t.Fatalf("idx_books_jlines_settles is not partial on settles != '': %s", indexSQL)
	}
	t.Logf("index: %s", indexSQL)
	recorded := arLStats(t, "ap_aging_stat1.json")
	// explainReading binds no values, so the statement carries a constant id.
	statements := []string{strings.ReplaceAll(settledByQuery, "{:entry}", "'booksnosuchent1'")}
	planUnder := func(reading arReading) ([]planStep, []string) {
		t.Helper()
		steps, _ := explainReading(t, app, reading, statements)
		plan := arStepsOf(steps, 0)
		var details []string
		for _, step := range plan {
			details = append(details, step.Detail)
		}
		t.Logf("%s: settledByQuery plan %q", reading.name, details)
		return plan, details
	}

	t.Run("recorded L statistics", func(t *testing.T) {
		plan, details := planUnder(arReading{name: "L statistics", stats: recorded})
		// The recorded book has no settled line ("0 0"). The index is partial
		// (settles != ''), so a SCAN of it reads only the settled lines, never
		// the whole of books_journal_lines; any other scan of the table fails.
		usesIndex := false
		for _, step := range plan {
			verb, alias := stepVerb(step.Detail)
			viaSettles := strings.Contains(step.Detail, "USING INDEX idx_books_jlines_settles")
			if alias == "s" && viaSettles && (verb == "SEARCH" || verb == "SCAN") {
				usesIndex = true
				continue
			}
			if verb == "SCAN" && slices.Contains(step.Tables, "books_journal_lines") {
				t.Errorf("step %q scans books_journal_lines without idx_books_jlines_settles; plan %q", step.Detail, details)
			}
		}
		if !usesIndex {
			t.Errorf("s is not read through idx_books_jlines_settles; plan %q", details)
		}
	})

	t.Run("many settled lines", func(t *testing.T) {
		stats := slices.Clone(recorded)
		found := false
		for i, s := range stats {
			if s.Idx != nil && *s.Idx == "idx_books_jlines_settles" {
				// A book where every settled line settles its own item: the
				// partial index holds 500000 lines, one per settles value.
				stats[i].Stat = "500000 1"
				found = true
			}
		}
		if !found {
			t.Fatal("the recorded statistics have no idx_books_jlines_settles row")
		}
		plan, details := planUnder(arReading{name: "many settled lines", stats: stats})
		seeksS, seeksT := false, false
		for _, step := range plan {
			verb, alias := stepVerb(step.Detail)
			if verb == "SEARCH" && alias == "s" && strings.Contains(step.Detail, "idx_books_jlines_settles") {
				seeksS = true
			}
			if verb == "SEARCH" && alias == "t" && strings.Contains(step.Detail, "idx_books_jlines_entry") {
				seeksT = true
			}
			if verb == "SCAN" && slices.Contains(step.Tables, "books_journal_lines") {
				t.Errorf("step %q scans books_journal_lines; plan %q", step.Detail, details)
			}
		}
		if !seeksS {
			t.Errorf("no SEARCH of s uses idx_books_jlines_settles; plan %q", details)
		}
		if !seeksT {
			t.Errorf("no SEARCH of t uses idx_books_jlines_entry; plan %q", details)
		}
	})
}

func TestSettles_AReversalOfASettledEntryIsAllowed(t *testing.T) {
	s := newSettleBook(t)
	mustPost(t, s.app, s.settler(t, s.c.Id, s.tLine.Id).Id, "")
	mustPost(t, s.app, reversalDraft(t, s.app, s.t, "2026-08-20").Id, "")
	rows := ofItem(arRows(t, s.app, receivableSourceLine), s.tLine.Id)
	if len(rows) != 3 {
		t.Errorf("the item has %d rows, want 3 (T, S and the reversal's line): %+v", len(rows), rows)
	}
	if got := netOf(rows); got != -17500 {
		t.Errorf("the item's rows add up to %d, want -17500: %+v", got, rows)
	}
	if day := settledOf(t, s.app, s.tLine.Id); day != receivableOpen {
		t.Errorf("the item has settled %q, want open %s", day, receivableOpen)
	}
	requireNoReceivableDrift(t, s.app)
}
