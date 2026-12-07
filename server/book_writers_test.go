package books

import (
	"context"
	"fmt"
	"net/http"
	"regexp"
	"testing"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tests"
	"github.com/pocketbase/dbx"
)

// Every Go writer stamps the book of the row it creates. Each test builds its
// env in the migrations' book A, copies every per-book row of A into a new
// book B, and drives the writer on B's copy. A keeps its rows and was written
// first, so a writer that leaves book to a hook with no link fails ("Choose a
// book."), a stamp from the wrong source fails the scope hook (the new row
// links B's rows), and a lookup without a book filter that finds A's
// settings, sequence or account either changes an A row or links across
// books. After the write no A row has changed and every row is in A or B.

// bookCopy is book B, copied from book A; ids maps each A row id to its copy's.
type bookCopy struct {
	from, book string
	ids        map[string]string
}

// idPattern matches a record id inside a stored value, also inside a JSON
// list of ids or a JSON object that names ids.
var idPattern = regexp.MustCompile(`[a-z0-9]{15}`)

// copyToSecondBook adds book B and copies every per-book row of A into it past
// the hooks, with new ids. Every id of an A row inside a value (a relation, a
// text link such as an entry's document, a JSON list) becomes its copy's id.
// B then holds the same settings, sequences, accounts, parties, documents and
// drafts as A.
func copyToSecondBook(t testing.TB, app core.App) bookCopy {
	t.Helper()
	c := bookCopy{from: defaultBookID(t, app), ids: map[string]string{}}
	c.book = mkBook(t, app, "Second", "second", "bookkeeper").Id
	// B takes A's settings and sequences in place of the new book's.
	for _, table := range bookStartRows {
		if _, err := app.DB().Delete(table, dbx.HashExp{bookField: c.book}).Execute(); err != nil {
			t.Fatalf("empty %s of the second book: %v", table, err)
		}
	}
	rowsOf := map[string][]dbx.NullStringMap{}
	for _, table := range bookScopedCollections {
		var rows []dbx.NullStringMap
		if err := app.DB().NewQuery("SELECT * FROM " + table + " WHERE book = {:book}").
			Bind(dbx.Params{"book": c.from}).All(&rows); err != nil {
			t.Fatalf("read the rows of %s: %v", table, err)
		}
		for _, row := range rows {
			c.ids[row["id"].String] = newRecordID()
		}
		rowsOf[table] = rows
	}
	remap := func(s string) string {
		return idPattern.ReplaceAllStringFunc(s, func(id string) string {
			if to, ok := c.ids[id]; ok {
				return to
			}
			return id
		})
	}
	for _, table := range bookScopedCollections {
		for _, row := range rowsOf[table] {
			values := dbx.Params{}
			for column, v := range row {
				if !v.Valid {
					values[column] = nil
					continue
				}
				values[column] = remap(v.String)
			}
			values[bookField] = c.book
			// A public link token is unique across books.
			if token, ok := values["public_token"].(string); ok && token != "" {
				fresh, err := newPublicToken()
				if err != nil {
					t.Fatal(err)
				}
				values["public_token"] = fresh
			}
			if _, err := app.DB().Insert(table, values).Execute(); err != nil {
				t.Fatalf("copy a row of %s to the second book: %v", table, err)
			}
		}
	}
	return c
}

// id is the id of the copy of A's row id.
func (c bookCopy) id(t testing.TB, id string) string {
	t.Helper()
	to, ok := c.ids[id]
	if !ok {
		t.Fatalf("no copy of row %s in the second book", id)
	}
	return to
}

// of is the stored copy of A's row r.
func (c bookCopy) of(t testing.TB, app core.App, collection string, r *core.Record) *core.Record {
	t.Helper()
	return reload(t, app, collection, c.id(t, r.Id))
}

// bookSnapshot is every per-book row of one book, as stored, by table.
type bookSnapshot map[string]string

func snapshotBook(t testing.TB, app core.App, book string) bookSnapshot {
	t.Helper()
	snap := bookSnapshot{}
	for _, table := range bookScopedCollections {
		var rows []dbx.NullStringMap
		if err := app.DB().NewQuery("SELECT * FROM " + table + " WHERE book = {:book} ORDER BY id").
			Bind(dbx.Params{"book": book}).All(&rows); err != nil {
			t.Fatalf("read the rows of %s: %v", table, err)
		}
		snap[table] = fmt.Sprint(rows)
	}
	return snap
}

// requireWrittenOnlyInB fails when a row of book A differs from before, or a
// per-book row is in neither book.
func requireWrittenOnlyInB(t testing.TB, app core.App, c bookCopy, before bookSnapshot) {
	t.Helper()
	after := snapshotBook(t, app, c.from)
	for _, table := range bookScopedCollections {
		if after[table] != before[table] {
			t.Errorf("a write in book B changed the rows of %s in book A", table)
		}
		var n int
		if err := app.DB().NewQuery("SELECT count(*) FROM " + table + " WHERE book NOT IN ({:a}, {:b})").
			Bind(dbx.Params{"a": c.from, "b": c.book}).Row(&n); err != nil {
			t.Fatalf("count the rows of %s: %v", table, err)
		}
		if n != 0 {
			t.Errorf("%s has %d rows in neither book", table, n)
		}
	}
}

func countIn(t testing.TB, app core.App, collection, book string) int64 {
	t.Helper()
	n, err := app.CountRecords(collection, dbx.HashExp{bookField: book})
	if err != nil {
		t.Fatalf("count %s: %v", collection, err)
	}
	return n
}

// requireGrewIn fails unless the write added rows of collection to book.
func requireGrewIn(t testing.TB, app core.App, collection, book string, before int64) {
	t.Helper()
	if n := countIn(t, app, collection, book); n <= before {
		t.Errorf("%s has %d rows in book B after the write, want more than %d", collection, n, before)
	}
}

// Each case builds its env and its draft in book A, and returns the write to
// run on B's copy.
func TestBookWriters_EveryDocumentKindPostsInItsBook(t *testing.T) {
	type write func(t *testing.T, c bookCopy)
	cases := []struct {
		name  string
		build func(t *testing.T) (*tests.TestApp, write)
	}{
		{"journal entry", func(t *testing.T) (*tests.TestApp, write) {
			env := newLedgerEnv(t)
			draft := mkDraft(t, env.app, "2026-05-31", ln{env.rent, 2000, 0}, ln{env.checking, 0, 2000})
			return env.app, func(t *testing.T, c bookCopy) {
				mustPost(t, env.app, c.id(t, draft.Id), env.users.bookkeeper.Id)
			}
		}},
		{"transfer", func(t *testing.T) (*tests.TestApp, write) {
			m := newBankMatchEnv(t)
			draft := transferDraft(t, m.app, "2026-09-10", m.checking, m.savings, 5000)
			return m.app, func(t *testing.T, c bookCopy) {
				mustPost(t, m.app, c.id(t, draft.Id), m.users.bookkeeper.Id)
			}
		}},
		{"invoice", func(t *testing.T) (*tests.TestApp, write) {
			ce := newCreditMemoEnv(t)
			inv, err := newInvoice(ce.app, ce.customer, nil)
			if err != nil {
				t.Fatalf("save a draft invoice: %v", err)
			}
			mkInvoiceLine(t, ce.app, inv, 0, item(ce.service, 1, 45000, false))
			return ce.app, func(t *testing.T, c bookCopy) {
				mustPostInvoice(t, ce.app, c.id(t, inv.Id), ce.users.bookkeeper.Id)
			}
		}},
		{"sales receipt", func(t *testing.T) (*tests.TestApp, write) {
			re := newReceiptEnv(t)
			r := re.mkReceipt(t, nil)
			mkReceiptLine(t, re.app, r, 0, item(re.service, 1, 45000, false))
			return re.app, func(t *testing.T, c bookCopy) {
				mustPostReceipt(t, re.app, c.id(t, r.Id), re.users.bookkeeper.Id)
			}
		}},
		{"credit memo", func(t *testing.T) (*tests.TestApp, write) {
			ce := newCreditMemoEnv(t)
			memo := ce.mkCreditMemo(t, nil)
			mkCreditMemoLine(t, ce.app, memo, 0, item(ce.service, 1, 45000, false))
			return ce.app, func(t *testing.T, c bookCopy) {
				mustPostCreditMemo(t, ce.app, c.id(t, memo.Id), ce.users.bookkeeper.Id)
			}
		}},
		{"refund receipt", func(t *testing.T) (*tests.TestApp, write) {
			rr := newRefundReceiptEnv(t)
			r := rr.mkRefundReceipt(t, nil)
			mkRefundReceiptLine(t, rr.app, r, 0, item(rr.service, 1, 45000, false))
			return rr.app, func(t *testing.T, c bookCopy) {
				mustPostRefundReceipt(t, rr.app, c.id(t, r.Id), rr.users.bookkeeper.Id)
			}
		}},
		{"payment", func(t *testing.T) (*tests.TestApp, write) {
			pe := newPaymentEnv(t)
			inv := pe.postedInvoice(t, pe.customer, 45000)
			p := pe.mkPayment(t, map[string]any{"amount": 45000})
			mkApplication(t, pe.app, p, inv, 0, 45000)
			return pe.app, func(t *testing.T, c bookCopy) {
				mustPostPayment(t, pe.app, c.id(t, p.Id), pe.users.bookkeeper.Id)
			}
		}},
		{"write-off", func(t *testing.T) (*tests.TestApp, write) {
			we := newWriteOffEnv(t)
			inv := we.postedInvoice(t, 50000)
			// A write-off is posted by its create.
			return we.app, func(t *testing.T, c bookCopy) {
				we.mkWriteOff(t, c.of(t, we.app, "books_invoices", inv), map[string]any{"account": c.id(t, we.badDebts.Id)})
			}
		}},
		{"deposit", func(t *testing.T) (*tests.TestApp, write) {
			src := depositSourcePosters["payment"](t)
			d, err := saveNew(src.app, depositsCol, map[string]any{"status": statusDraft, "date": depositDay, "deposit_to": src.bank.Id})
			if err != nil {
				t.Fatalf("save a draft deposit: %v", err)
			}
			mkDepositItem(t, src.app, d, src.line, 0)
			mkDepositLine(t, src.app, d, 0, map[string]any{"account": src.income.Id, "amount": 1000})
			return src.app, func(t *testing.T, c bookCopy) {
				mustPostDeposit(t, src.app, c.id(t, d.Id), src.users.bookkeeper.Id)
			}
		}},
		{"bill", func(t *testing.T) (*tests.TestApp, write) {
			be := newBillEnv(t)
			bill := mkBill(t, be.app, be.summit, nil)
			mkBillLine(t, be.app, bill, 0, accountLine(be.software, 12500))
			mkBillLine(t, be.app, bill, 1, productLine(be.patchCable, 2, 310))
			return be.app, func(t *testing.T, c bookCopy) {
				mustPostBill(t, be.app, c.id(t, bill.Id), be.users.bookkeeper.Id)
			}
		}},
		{"expense", func(t *testing.T) (*tests.TestApp, write) {
			ee := newExpenseEnv(t)
			exp := ee.mkExpense(t, map[string]any{"vendor": ee.officeSupply.Id})
			mkExpenseLine(t, ee.app, exp, 0, accountLine(ee.software, 12500))
			return ee.app, func(t *testing.T, c bookCopy) {
				mustPostExpense(t, ee.app, c.id(t, exp.Id), ee.users.bookkeeper.Id)
			}
		}},
		{"bill payment", func(t *testing.T) (*tests.TestApp, write) {
			bp := newBillPayEnv(t)
			bill := bp.postedBill(t, bp.summit, 45000)
			// A bill payment is posted by its create batch.
			return bp.app, func(t *testing.T, c bookCopy) {
				bp.pay(t, c.of(t, bp.app, "books_vendors", bp.summit),
					map[string]any{"paid_from": c.id(t, bp.checking1000.Id)},
					payLine{c.of(t, bp.app, "books_bills", bill), 45000})
			}
		}},
		{"vendor credit", func(t *testing.T) (*tests.TestApp, write) {
			ve := newBillAndVendorCreditEnv(t)
			vc := ve.mkVendorCredit(t, ve.officeSupply, nil)
			mkVendorCreditLine(t, ve.app, vc, 0, accountLine(ve.software, 12500))
			return ve.app, func(t *testing.T, c bookCopy) {
				mustPostVendorCredit(t, ve.app, c.id(t, vc.Id), ve.users.bookkeeper.Id)
			}
		}},
		{"vendor refund", func(t *testing.T) (*tests.TestApp, write) {
			re := newRefundEnv(t)
			credit := re.postedCredit(t, re.pacificPower, vendorCreditDay, billAmount{re.rent, 30000})
			r := re.mkRefund(t, nil)
			mkRefundLine(t, re.app, r, credit, 0, 15000)
			return re.app, func(t *testing.T, c bookCopy) {
				mustPostRefund(t, re.app, c.id(t, r.Id), re.users.bookkeeper.Id)
			}
		}},
		{"inventory adjustment", func(t *testing.T) (*tests.TestApp, write) {
			se := newAdjustmentEnv(t)
			draft := se.draftAdjustment(t, "2026-03-01", se.stockIn(4, 4000))
			return se.app, func(t *testing.T, c bookCopy) {
				if err := se.postAdjustment(c.id(t, draft.Id)); err != nil {
					t.Fatalf("post the adjustment: %v", err)
				}
				// Books' own adjustment, of B's widget.
				se.widget = c.of(t, se.app, "books_products", se.widget)
				se.mustAdjust(t, "2026-03-02", se.stockOut(1))
			}
		}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			app, post := tc.build(t)
			c := copyToSecondBook(t, app)
			before := snapshotBook(t, app, c.from)
			// Each write fails the test unless it posts.
			post(t, c)
			requireWrittenOnlyInB(t, app, c, before)
		})
	}
}

func TestBookWriters_CategorizeStampsTheBook(t *testing.T) {
	env := newCatEnv(t)
	txn := env.bankTxn(t, catDay, -8647, "for_review")
	c := copyToSecondBook(t, env.app)
	before := snapshotBook(t, env.app, c.from)

	cat := env.mustCategorize(t, c.of(t, env.app, "books_bank_transactions", txn), "categorize",
		[]catLine{{Account: c.id(t, env.rent.Id), Amount: 8647}},
		map[string]any{"vendor": c.id(t, env.vendor.Id), "memo": "September rent"})
	if got := env.entryOf(t, cat).GetString(bookField); got != c.book {
		t.Errorf("the categorization's entry is in book %q, want %q", got, c.book)
	}
	requireWrittenOnlyInB(t, env.app, c, before)
}

func TestBookWriters_DocumentSendStampsTheBook(t *testing.T) {
	env := newDSEnv(t)
	inv := env.doc(t, "invoice", "posted", nil)
	c := copyToSecondBook(t, env.app)
	before := snapshotBook(t, env.app, c.from)

	item := dsItem{Kind: "invoice", ID: c.id(t, inv.Id), To: dsTo}
	requireSentOne(t, env.post(t, item), item)
	requireGrewIn(t, env.app, documentSendsCollection, c.book, 0)
	requireWrittenOnlyInB(t, env.app, c, before)
}

func TestBookWriters_StatementOfTheBooksCustomer(t *testing.T) {
	env := newSREnv(t)
	c := copyToSecondBook(t, env.app)
	before := snapshotBook(t, env.app, c.from)

	stored := env.statement(t, c.of(t, env.app, "books_customers", env.aspen))
	client := newSRClient(t, env.app)
	answer := srAnswerOf(t, client.do(tokenFor(t, env.users.bookkeeper), http.MethodPost, srSendURL,
		srSendBody(srSendItem{ID: stored.Id, To: srAddress})))
	if len(answer.Sent) != 1 || len(answer.Failed) != 0 {
		t.Fatalf("answer %+v, want one sent row and no failure", answer)
	}
	if got := reload(t, env.app, statementsCollection, stored.Id).GetString(bookField); got != c.book {
		t.Errorf("the statement is in book %q, want %q", got, c.book)
	}
	requireWrittenOnlyInB(t, env.app, c, before)
}

func TestBookWriters_CashBasisTaxRowsOfAPayment(t *testing.T) {
	ce := newCashTaxEnv(t)
	inv := ce.taxedInvoiceOn(t, ce.eight, "2026-03-01", 100000)
	c := copyToSecondBook(t, ce.app)
	before := snapshotBook(t, ce.app, c.from)
	taxRows := countIn(t, ce.app, cashTaxLinesCol, c.book)

	invB := c.of(t, ce.app, "books_invoices", inv)
	total := invB.GetInt("total")
	p, err := saveNew(ce.app, "books_payments", map[string]any{
		"customer": c.id(t, ce.customer.Id), "status": "draft", "date": "2026-03-15",
		"amount": total, "deposit_to": c.id(t, ce.checking.Id),
	})
	if err != nil {
		t.Fatalf("save a draft payment in book B: %v", err)
	}
	mkApplication(t, ce.app, p, invB, 0, int64(total))
	mustPostPayment(t, ce.app, p.Id, ce.actor)
	requireGrewIn(t, ce.app, cashTaxLinesCol, c.book, taxRows)
	requireWrittenOnlyInB(t, ce.app, c, before)
}

func TestBookWriters_AutoReversalOfTheBooksEntry(t *testing.T) {
	env := newLedgerEnv(t)
	entry := accrual(t, env, "2026-05-31", "2026-06-01")
	c := copyToSecondBook(t, env.app)
	// Only B's copy is due, so the sweep writes in B alone.
	if _, err := env.app.DB().NewQuery("UPDATE books_journal_entries SET auto_reverse_on = '' WHERE id = {:id}").
		Bind(dbx.Params{"id": entry.Id}).Execute(); err != nil {
		t.Fatal(err)
	}
	before := snapshotBook(t, env.app, c.from)

	if n, err := runAutoReversals(context.Background(), env.app, at("2026-06-01", 1)); err != nil || n != 1 {
		t.Fatalf("sweep posted %d, err %v; want 1", n, err)
	}
	if got := findReversal(t, env.app, c.id(t, entry.Id)).GetString(bookField); got != c.book {
		t.Errorf("the auto-reversal is in book %q, want %q", got, c.book)
	}
	requireWrittenOnlyInB(t, env.app, c, before)
}
