package books

import (
	"context"
	"net/http"
	"testing"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tests"
	"github.com/pocketbase/dbx"
)

// Every Go writer stamps the book of the row it creates. With two books the
// scope hook fills book only from a link, so a writer that leaves book empty
// on a row with no link is refused ("Choose a book."), and a writer that took
// another book's settings or accounts would write rows outside its book.

// moveToSecondBook adds a second book and moves every per-book row (settings
// and sequences included) into it, past the hooks. The env's fixtures and
// drafts then belong to the new book, and the migrations' book is left empty,
// so a writer that falls back to the oldest book shows.
func moveToSecondBook(t testing.TB, app core.App) string {
	t.Helper()
	from := defaultBookID(t, app)
	to := mkBook(t, app, "Second", "second", "bookkeeper").Id
	for _, table := range bookScopedCollections {
		if _, err := app.DB().NewQuery("UPDATE " + table + " SET book = {:to} WHERE book = {:from}").
			Bind(dbx.Params{"to": to, "from": from}).Execute(); err != nil {
			t.Fatalf("move the rows of %s to the second book: %v", table, err)
		}
	}
	return to
}

// requireEveryRowIn fails for each per-book table that holds a row outside book.
func requireEveryRowIn(t testing.TB, app core.App, book string) {
	t.Helper()
	for _, table := range bookScopedCollections {
		var n int
		if err := app.DB().NewQuery("SELECT count(*) FROM " + table + " WHERE book != {:book}").
			Bind(dbx.Params{"book": book}).Row(&n); err != nil {
			t.Fatalf("count the rows of %s: %v", table, err)
		}
		if n != 0 {
			t.Errorf("%s has %d rows outside the second book", table, n)
		}
	}
}

// requireRowsIn fails unless collection holds at least one row, all of them in book.
func requireRowsIn(t testing.TB, app core.App, collection, book string) {
	t.Helper()
	rows, err := app.FindAllRecords(collection)
	if err != nil {
		t.Fatalf("read %s: %v", collection, err)
	}
	if len(rows) == 0 {
		t.Fatalf("%s has no rows", collection)
	}
	for _, r := range rows {
		if got := r.GetString(bookField); got != book {
			t.Errorf("%s row %s is in book %q, want %q", collection, r.Id, got, book)
		}
	}
}

// Each case builds its env and its draft in the one book, and returns the post
// to run once the rows are in the second book.
func TestBookWriters_EveryDocumentKindPostsInItsBook(t *testing.T) {
	cases := []struct {
		name       string
		collection string
		build      func(t *testing.T) (*tests.TestApp, func(t *testing.T))
	}{
		{"journal entry", "books_journal_entries", func(t *testing.T) (*tests.TestApp, func(t *testing.T)) {
			env := newLedgerEnv(t)
			draft := mkDraft(t, env.app, "2026-05-31", ln{env.rent, 2000, 0}, ln{env.checking, 0, 2000})
			return env.app, func(t *testing.T) { mustPost(t, env.app, draft.Id, env.users.bookkeeper.Id) }
		}},
		{"transfer", "books_journal_entries", func(t *testing.T) (*tests.TestApp, func(t *testing.T)) {
			m := newBankMatchEnv(t)
			draft := transferDraft(t, m.app, "2026-09-10", m.checking, m.savings, 5000)
			return m.app, func(t *testing.T) { mustPost(t, m.app, draft.Id, m.users.bookkeeper.Id) }
		}},
		{"invoice", "books_invoices", func(t *testing.T) (*tests.TestApp, func(t *testing.T)) {
			ce := newCreditMemoEnv(t)
			inv, err := newInvoice(ce.app, ce.customer, nil)
			if err != nil {
				t.Fatalf("save a draft invoice: %v", err)
			}
			mkInvoiceLine(t, ce.app, inv, 0, item(ce.service, 1, 45000, false))
			return ce.app, func(t *testing.T) { mustPostInvoice(t, ce.app, inv.Id, ce.users.bookkeeper.Id) }
		}},
		{"sales receipt", "books_sales_receipts", func(t *testing.T) (*tests.TestApp, func(t *testing.T)) {
			re := newReceiptEnv(t)
			r := re.mkReceipt(t, nil)
			mkReceiptLine(t, re.app, r, 0, item(re.service, 1, 45000, false))
			return re.app, func(t *testing.T) { mustPostReceipt(t, re.app, r.Id, re.users.bookkeeper.Id) }
		}},
		{"credit memo", "books_credit_memos", func(t *testing.T) (*tests.TestApp, func(t *testing.T)) {
			ce := newCreditMemoEnv(t)
			memo := ce.mkCreditMemo(t, nil)
			mkCreditMemoLine(t, ce.app, memo, 0, item(ce.service, 1, 45000, false))
			return ce.app, func(t *testing.T) { mustPostCreditMemo(t, ce.app, memo.Id, ce.users.bookkeeper.Id) }
		}},
		{"refund receipt", refundReceiptsCollection, func(t *testing.T) (*tests.TestApp, func(t *testing.T)) {
			rr := newRefundReceiptEnv(t)
			r := rr.mkRefundReceipt(t, nil)
			mkRefundReceiptLine(t, rr.app, r, 0, item(rr.service, 1, 45000, false))
			return rr.app, func(t *testing.T) { mustPostRefundReceipt(t, rr.app, r.Id, rr.users.bookkeeper.Id) }
		}},
		{"payment", "books_payments", func(t *testing.T) (*tests.TestApp, func(t *testing.T)) {
			pe := newPaymentEnv(t)
			inv := pe.postedInvoice(t, pe.customer, 45000)
			p := pe.mkPayment(t, map[string]any{"amount": 45000})
			mkApplication(t, pe.app, p, inv, 0, 45000)
			return pe.app, func(t *testing.T) { mustPostPayment(t, pe.app, p.Id, pe.users.bookkeeper.Id) }
		}},
		{"write-off", writeOffsTable, func(t *testing.T) (*tests.TestApp, func(t *testing.T)) {
			we := newWriteOffEnv(t)
			inv := we.postedInvoice(t, 50000)
			// A write-off is posted by its create, which links the invoice.
			return we.app, func(t *testing.T) { we.mkWriteOff(t, inv, nil) }
		}},
		{"deposit", depositsCol, func(t *testing.T) (*tests.TestApp, func(t *testing.T)) {
			src := depositSourcePosters["payment"](t)
			d, err := saveNew(src.app, depositsCol, map[string]any{"status": statusDraft, "date": depositDay, "deposit_to": src.bank.Id})
			if err != nil {
				t.Fatalf("save a draft deposit: %v", err)
			}
			mkDepositItem(t, src.app, d, src.line, 0)
			mkDepositLine(t, src.app, d, 0, map[string]any{"account": src.income.Id, "amount": 1000})
			return src.app, func(t *testing.T) { mustPostDeposit(t, src.app, d.Id, src.users.bookkeeper.Id) }
		}},
		{"bill", "books_bills", func(t *testing.T) (*tests.TestApp, func(t *testing.T)) {
			be := newBillEnv(t)
			bill := mkBill(t, be.app, be.summit, nil)
			mkBillLine(t, be.app, bill, 0, accountLine(be.software, 12500))
			mkBillLine(t, be.app, bill, 1, productLine(be.patchCable, 2, 310))
			return be.app, func(t *testing.T) { mustPostBill(t, be.app, bill.Id, be.users.bookkeeper.Id) }
		}},
		{"expense", "books_expenses", func(t *testing.T) (*tests.TestApp, func(t *testing.T)) {
			ee := newExpenseEnv(t)
			exp := ee.mkExpense(t, map[string]any{"vendor": ee.officeSupply.Id})
			mkExpenseLine(t, ee.app, exp, 0, accountLine(ee.software, 12500))
			return ee.app, func(t *testing.T) { mustPostExpense(t, ee.app, exp.Id, ee.users.bookkeeper.Id) }
		}},
		{"bill payment", billPaymentsCol, func(t *testing.T) (*tests.TestApp, func(t *testing.T)) {
			bp := newBillPayEnv(t)
			bill := bp.postedBill(t, bp.summit, 45000)
			// A bill payment is posted by its create batch, which links the vendor.
			return bp.app, func(t *testing.T) { bp.pay(t, bp.summit, nil, payLine{bill, 45000}) }
		}},
		{"vendor credit", "books_vendor_credits", func(t *testing.T) (*tests.TestApp, func(t *testing.T)) {
			ve := newBillAndVendorCreditEnv(t)
			vc := ve.mkVendorCredit(t, ve.officeSupply, nil)
			mkVendorCreditLine(t, ve.app, vc, 0, accountLine(ve.software, 12500))
			return ve.app, func(t *testing.T) { mustPostVendorCredit(t, ve.app, vc.Id, ve.users.bookkeeper.Id) }
		}},
		{"vendor refund", refundsCol, func(t *testing.T) (*tests.TestApp, func(t *testing.T)) {
			re := newRefundEnv(t)
			credit := re.postedCredit(t, re.pacificPower, vendorCreditDay, billAmount{re.rent, 30000})
			r := re.mkRefund(t, nil)
			mkRefundLine(t, re.app, r, credit, 0, 15000)
			return re.app, func(t *testing.T) { mustPostRefund(t, re.app, r.Id, re.users.bookkeeper.Id) }
		}},
		{"inventory adjustment", inventoryAdjustmentsCollection, func(t *testing.T) (*tests.TestApp, func(t *testing.T)) {
			se := newAdjustmentEnv(t)
			draft := se.draftAdjustment(t, "2026-03-01", se.stockIn(4, 4000))
			return se.app, func(t *testing.T) {
				if err := se.postAdjustment(draft.Id); err != nil {
					t.Fatalf("post the adjustment: %v", err)
				}
				// Books' own adjustment takes the book of its product, read
				// again: the env's copy still holds the book it was made in.
				se.widget = reload(t, se.app, "books_products", se.widget.Id)
				se.mustAdjust(t, "2026-03-02", se.stockOut(1))
			}
		}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			app, post := tc.build(t)
			book := moveToSecondBook(t, app)
			post(t)
			requireRowsIn(t, app, tc.collection, book)
			requireRowsIn(t, app, "books_journal_entries", book)
			requireEveryRowIn(t, app, book)
		})
	}
}

func TestBookWriters_CategorizeStampsTheBook(t *testing.T) {
	c := newCatEnv(t)
	txn := c.bankTxn(t, catDay, -8647, "for_review")
	book := moveToSecondBook(t, c.app)

	cat := c.mustCategorize(t, txn, "categorize", []catLine{{Account: c.rent.Id, Amount: 8647}},
		map[string]any{"vendor": c.vendor.Id, "memo": "September rent"})
	if got := c.entryOf(t, cat).GetString(bookField); got != book {
		t.Errorf("the categorization's entry is in book %q, want %q", got, book)
	}
	requireRowsIn(t, c.app, matchesCollection, book)
	requireEveryRowIn(t, c.app, book)
}

func TestBookWriters_DocumentSendStampsTheBook(t *testing.T) {
	env := newDSEnv(t)
	inv := env.doc(t, "invoice", "posted", nil)
	book := moveToSecondBook(t, env.app)

	item := dsItem{Kind: "invoice", ID: inv.Id, To: dsTo}
	requireSentOne(t, env.post(t, item), item)
	requireRowsIn(t, env.app, documentSendsCollection, book)
	requireEveryRowIn(t, env.app, book)
}

func TestBookWriters_StatementOfTheBooksCustomer(t *testing.T) {
	env := newSREnv(t)
	book := moveToSecondBook(t, env.app)

	stored := env.statement(t, env.aspen)
	client := newSRClient(t, env.app)
	answer := srAnswerOf(t, client.do(tokenFor(t, env.users.bookkeeper), http.MethodPost, srSendURL,
		srSendBody(srSendItem{ID: stored.Id, To: srAddress})))
	if len(answer.Sent) != 1 || len(answer.Failed) != 0 {
		t.Fatalf("answer %+v, want one sent row and no failure", answer)
	}
	requireRowsIn(t, env.app, statementsCollection, book)
	requireEveryRowIn(t, env.app, book)
}

func TestBookWriters_CashBasisTaxRowsOfAPayment(t *testing.T) {
	ce := newCashTaxEnv(t)
	inv := ce.taxedInvoiceOn(t, ce.eight, "2026-03-01", 100000)
	book := moveToSecondBook(t, ce.app)

	ce.payOn(t, inv, "2026-03-15", inv.GetInt64("total"))
	requireRowsIn(t, ce.app, cashTaxLinesCol, book)
	requireEveryRowIn(t, ce.app, book)
}

func TestBookWriters_AutoReversalOfTheBooksEntry(t *testing.T) {
	env := newLedgerEnv(t)
	entry := accrual(t, env, "2026-05-31", "2026-06-01")
	book := moveToSecondBook(t, env.app)

	if n, err := runAutoReversals(context.Background(), env.app, at("2026-06-01", 1)); err != nil || n != 1 {
		t.Fatalf("sweep posted %d, err %v; want 1", n, err)
	}
	if got := findReversal(t, env.app, entry.Id).GetString(bookField); got != book {
		t.Errorf("the auto-reversal is in book %q, want %q", got, book)
	}
	requireEveryRowIn(t, env.app, book)
}
