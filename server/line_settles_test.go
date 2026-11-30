package books

import (
	"database/sql"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"testing"

	"github.com/pocketbase/pocketbase/core"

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
)

func TestSettlesMigration(t *testing.T) {
	app := newBooksApp(t)
	col, err := app.FindCollectionByNameOrId("books_journal_lines")
	if err != nil {
		t.Fatalf("find books_journal_lines: %v", err)
	}
	field, ok := col.Fields.GetByName("settles").(*core.RelationField)
	if !ok {
		t.Fatalf("books_journal_lines.settles is %T, want *core.RelationField", col.Fields.GetByName("settles"))
	}
	if field.CollectionId != col.Id || field.MaxSelect != 1 || field.CascadeDelete {
		t.Errorf("settles = collection %s, max %d, cascade %v; want the lines (%s), max 1, no cascade",
			field.CollectionId, field.MaxSelect, field.CascadeDelete, col.Id)
	}
	var name string
	err = app.DB().NewQuery("SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'idx_books_jlines_settles'").Row(&name)
	if err != nil || name != "idx_books_jlines_settles" {
		t.Errorf("index idx_books_jlines_settles: name %q, err %v; want it present", name, err)
	}
}

func TestSettlesMigration_DownRemovesFieldAndIndex(t *testing.T) {
	const file = "2100000050_add_books_journal_line_settles.js"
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
