package books

import (
	"bytes"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/dbx"
)

// bookAccounts saves a bank and an equity account in a book, so an entry
// between them touches no income or expense account. suffix keeps the names
// apart.
func bookAccounts(t testing.TB, app core.App, bookID, suffix string) (bank, equity *core.Record) {
	t.Helper()
	bank = saveRecord(t, app, "books_accounts", map[string]any{
		"book": bookID, "name": "Checking " + bookID + " " + suffix, "type": "bank", "detail_type": "checking",
	})
	equity = saveRecord(t, app, "books_accounts", map[string]any{
		"book": bookID, "name": "Owner investment " + bookID + " " + suffix, "type": "equity", "detail_type": "owners_equity",
	})
	return bank, equity
}

// mkDraftIn saves a balanced manual draft dated day in a book, between two
// new accounts of that book (one draft per book and day).
func mkDraftIn(t testing.TB, env *ledgerEnv, bookID, day string) *core.Record {
	t.Helper()
	bank, equity := bookAccounts(t, env.app, bookID, day)
	entry := saveRecord(t, env.app, "books_journal_entries", map[string]any{
		"book": bookID, "date": day, "status": "draft", "doc_type": "journal", "origin": "manual",
	})
	for i, l := range []ln{{bank, 5000, 0}, {equity, 0, 5000}} {
		saveRecord(t, env.app, "books_journal_lines", map[string]any{
			"entry": entry.Id, "account": l.account.Id, "debit": l.debit, "credit": l.credit, "position": i,
		})
	}
	return entry
}

func TestBookSettings_EachBookNumbersOnItsOwn(t *testing.T) {
	env := newLedgerEnv(t)
	a := defaultBookID(t, env.app)
	b := mkBookWithSettings(t, env.app, "Second", "second", "bookkeeper").Id
	poster := env.users.bookkeeper.Id
	entryA := mustPost(t, env.app, mkDraftIn(t, env, a, "2026-06-15").Id, poster)
	entryB := mustPost(t, env.app, mkDraftIn(t, env, b, "2026-06-15").Id, poster)
	if entryA.GetString("number") != "1" || entryB.GetString("number") != "1" {
		t.Fatalf("journal numbers A=%q B=%q, want 1 each", entryA.GetString("number"), entryB.GetString("number"))
	}
	for _, book := range []string{a, b} {
		err := env.app.RunInTransaction(func(tx core.App) error {
			_, number, err := allocateNumber(tx, book, docTypeInvoice)
			if err == nil && number != "1001" {
				t.Errorf("first invoice number of book %s = %q, want 1001", book, number)
			}
			return err
		})
		if err != nil {
			t.Fatalf("allocate an invoice number in %s: %v", book, err)
		}
	}
}

// The sequence guard compares a book's next number with the numbers that
// book issued, not another book's.
func TestBookSettings_ASequenceGuardReadsItsOwnBook(t *testing.T) {
	env := newLedgerEnv(t)
	a := defaultBookID(t, env.app)
	b := mkBookWithSettings(t, env.app, "Second", "second", "bookkeeper").Id
	poster := env.users.bookkeeper.Id
	mustPost(t, env.app, mkDraftIn(t, env, a, "2026-06-15").Id, poster)
	mustPost(t, env.app, mkDraftIn(t, env, a, "2026-06-16").Id, poster)
	seqB, err := env.app.FindFirstRecordByFilter("books_doc_sequences",
		"book = {:book} && doc_type = 'journal'", dbx.Params{"book": b})
	if err != nil {
		t.Fatal(err)
	}
	if err := setFields(t, env.app, "books_doc_sequences", seqB.Id, map[string]any{"next_number": 2}); err != nil {
		t.Errorf("book B issued no journal number, but its next number 2 is refused: %v", err)
	}
	seqA, err := env.app.FindFirstRecordByFilter("books_doc_sequences",
		"book = {:book} && doc_type = 'journal'", dbx.Params{"book": a})
	if err != nil {
		t.Fatal(err)
	}
	requireRefused(t, setFields(t, env.app, "books_doc_sequences", seqA.Id, map[string]any{"next_number": 2}),
		"Numbers up to 2 are already used")
}

func TestBookSettings_EachBookChecksItsOwnCloseDate(t *testing.T) {
	env := newLedgerEnv(t)
	a := defaultBookID(t, env.app)
	b := mkBookWithSettings(t, env.app, "Second", "second", "bookkeeper").Id
	poster := env.users.bookkeeper.Id
	setCloseDate(t, env.app, a, "2026-06-30")
	mustPost(t, env.app, mkDraftIn(t, env, b, "2026-06-15").Id, poster)
	requireRefused(t, setStatus(env.app, mkDraftIn(t, env, a, "2026-06-15").Id, statusPosted, poster), "closed")
}

func TestBookSettings_ANewRowTakesItsBooksCurrency(t *testing.T) {
	env := newLedgerEnv(t)
	a := defaultBookID(t, env.app)
	b := mkBookWithSettings(t, env.app, "Second", "second", "bookkeeper").Id
	// The settings guard refuses any change of the currency, so the test
	// writes it past the hooks, as a new book would be made with it.
	if _, err := env.app.DB().Update("books_settings", dbx.Params{"currency": "EUR"},
		dbx.HashExp{"book": b}).Execute(); err != nil {
		t.Fatalf("set book B's currency: %v", err)
	}
	for _, tc := range []struct{ book, want string }{{a, "USD"}, {b, "EUR"}} {
		account := saveRecord(t, env.app, "books_accounts", map[string]any{
			"book": tc.book, "name": "Savings " + tc.book, "type": "bank", "detail_type": "savings",
		})
		if got := account.GetString("currency"); got != tc.want {
			t.Errorf("account in %s: currency %q, want %q", tc.book, got, tc.want)
		}
		income := saveRecord(t, env.app, "books_accounts", map[string]any{
			"book": tc.book, "name": "Advice income " + tc.book, "type": "income", "detail_type": "service_income",
		})
		product := saveRecord(t, env.app, "books_products", map[string]any{
			"book": tc.book, "name": "Advice " + tc.book, "type": "service", "income_account": income.Id,
		})
		if got := product.GetString("currency"); got != tc.want {
			t.Errorf("product in %s: currency %q, want %q", tc.book, got, tc.want)
		}
	}
}

func TestBookSettings_NoCodeReadsTheFixedSettingsID(t *testing.T) {
	files, err := filepath.Glob("*.go")
	if err != nil {
		t.Fatal(err)
	}
	for _, f := range files {
		if strings.HasSuffix(f, "_test.go") {
			continue
		}
		b, err := os.ReadFile(f)
		if err != nil {
			t.Fatal(err)
		}
		if bytes.Contains(b, []byte("bookssettings01")) || bytes.Contains(b, []byte(`"booksseq`)) {
			t.Errorf("%s reads a fixed settings or sequence id", f)
		}
	}
}
