package books

import (
	"fmt"
	"net/http"
	"strings"
	"testing"
)

// paymentPostStatements posts, in one batch as the CLI sends it, one payment
// that pays each of `invoices` posted invoices 1.00, and returns the
// statements of the batch.
func paymentPostStatements(t *testing.T, invoices int) []string {
	t.Helper()
	return paymentPostStatementsIn(t, invoices, false)
}

// paymentPostStatementsIn is paymentPostStatements, with a second, empty book
// when secondBook is set: with one book the book-scope hook reads no linked
// row, so only a second book shows what those reads cost.
func paymentPostStatementsIn(t *testing.T, invoices int, secondBook bool) []string {
	t.Helper()
	env := newPaymentEnv(t)
	enableBatch(t, env.app)
	if secondBook {
		mkBook(t, env.app, "Second", "second", "none")
	}
	ids := make([]string, invoices)
	for i := range ids {
		ids[i] = env.postedInvoice(t, env.customer, 100).Id
	}
	const payment = "clipaymentcost1"
	ops := []string{cliOp("POST", "books_payments", "", fmt.Sprintf(`{"amount":%d,"customer":%q,"date":"2026-11-04","id":%q,"status":"draft"}`, 100*invoices, env.customer.Id, payment))}
	for position, id := range ids {
		ops = append(ops, rowOp("books_payment_applications", "payment", payment, position, fmt.Sprintf(`"amount":100,"invoice":%q`, id)))
	}
	ops = append(ops, cliOp("PATCH", "books_payments", payment, `{"status":"posted"}`))
	took, statements := statementsOf(t, env.app, apiReq{
		method: http.MethodPost, url: "/api/batch", token: tokenFor(t, env.users.bookkeeper),
		body: batchBody(ops...), want: http.StatusOK,
	})
	t.Logf("post of a payment of %d invoices in one batch: %s, %d statements", invoices, took, len(statements))
	requireNoDrift(t, env.app)
	return statements
}

// paymentPostStatementsPerInvoice bounds the statements that each invoice of
// a CLI payment adds to its batch. PocketBase ends a batch after its timeout
// (3s, coreserver/batch_settings.go) and a payment may apply to 500 invoices
// (TestCLIDocuments_PaymentTakesAtMost500Invoices), so the wall time of that
// batch is about 500 times this many statements; the count, unlike the time,
// is the same on every machine and under any load. Measured 2026-12-07 with
// every save validated: 36 with one book (the application's create and its
// checks; the invoice's balance save, its field checks with one read for each
// link of the invoice, and its guards; the invoice's cash-basis rows, each
// with its field checks), and 3 more with two books (the book-scope hook
// reads the invoice of each application twice, once to fill its book and once
// to check it, and the entry of each invoice once). A save that skips its
// field checks would save 13 of these, but no saving of statements is worth a
// write that is not checked. 100 invoices take about 150 ms, well inside the
// batch's timeout at 500.
const (
	paymentPostStatementsPerInvoice         = 36
	paymentPostStatementsPerInvoiceTwoBooks = 39
)

func TestBatchCost_PaymentPostStatementsPerInvoice(t *testing.T) {
	for _, c := range []struct {
		secondBook bool
		bound      int
	}{
		{false, paymentPostStatementsPerInvoice},
		{true, paymentPostStatementsPerInvoiceTwoBooks},
	} {
		t.Run(fmt.Sprintf("second book %v", c.secondBook), func(t *testing.T) {
			small := len(paymentPostStatementsIn(t, 50, c.secondBook))
			large := len(paymentPostStatementsIn(t, 100, c.secondBook))
			if grew := large - small; grew > c.bound*50 {
				t.Errorf("50 more invoices add %d statements to the payment's batch, want at most %d for each invoice (%d for 50 invoices, %d for 100)",
					grew, c.bound, small, large)
			}
		})
	}
}

// isCashMonthSum matches the read that sums one account's cash rows of one
// month (cashMonthSumSQL), which reads every cash row of that month.
func isCashMonthSum(statement string) bool {
	return strings.Contains(statement, "COUNT(*) AS n") && strings.Contains(statement, "FROM books_cash_basis_lines")
}

func countMatching(statements []string, match func(string) bool) int {
	n := 0
	for _, s := range statements {
		if match(s) {
			n++
		}
	}
	return n
}

// A payment of many invoices is one batch, and PocketBase ends a batch after
// its timeout (3s), so the post of each invoice must stay cheap. Every invoice
// of one payment writes its cash rows in the same accounts and month: the
// stored cash month is summed again one time for each write, not one time for
// each invoice, or each invoice reads every cash row of that month and the
// post reads N*N rows.
func TestBatchCost_PaymentPostSumsEachCashMonthOnce(t *testing.T) {
	small := countMatching(paymentPostStatements(t, 50), isCashMonthSum)
	large := countMatching(paymentPostStatements(t, 100), isCashMonthSum)
	if large != small {
		t.Fatalf("cash month sums: %d for 50 invoices, %d for 100, want the same count: the post sums a cash month again for each invoice", small, large)
	}
}

// isReceivableInvoiceRefresh matches the reads and writes of the stored
// receivable rows of one invoice (refreshReceivableInvoice).
func isReceivableInvoiceRefresh(statement string) bool {
	return strings.Contains(statement, "FROM books_receivable_items WHERE item = ")
}

// The post lowers the balance of each invoice the payment pays. A receivable
// row reads no balance, and the payment's own update stores its rows on every
// invoice (refreshReceivablePayment), so that balance save stores no
// receivable row of the invoice again: the post of N invoices does not run N
// refreshes that write what the payment's one refresh writes.
func TestBatchCost_PaymentPostRefreshesNoInvoiceReceivables(t *testing.T) {
	if n := countMatching(paymentPostStatements(t, 50), isReceivableInvoiceRefresh); n != 0 {
		t.Fatalf("%d statements refresh the receivable rows of an invoice in the post of a payment of 50 invoices, want 0", n)
	}
}

// isPayableBillRefresh matches the reads and writes of the stored payable rows
// of one bill (refreshPayableBill).
func isPayableBillRefresh(statement string) bool {
	return strings.Contains(statement, "FROM books_payable_items WHERE (item = ")
}

// The post, the correction and the void of a bill payment move the balance of
// each bill it pays: a correction releases the original's lines and applies
// its own. A payable row reads no balance, and the payment's own update stores
// its lines on every bill (refreshPayablePayment), so those balance saves
// store no payable row of the bill again.
func TestBatchCost_BillPaymentPostCorrectionAndVoidRefreshNoBillPayables(t *testing.T) {
	const bills = 50
	env := newBillPayEnv(t)
	ids := make([]string, bills)
	for i := range ids {
		ids[i] = env.postedBill(t, env.summit, 100).Id
	}
	token := tokenFor(t, env.users.bookkeeper)
	// postBatch posts, in one batch as the CLI sends it, a bill payment of
	// 1.00 on each bill, with the extra header fields, and returns the
	// statements of the batch.
	postBatch := func(payment, extra string) []string {
		ops := []string{cliOp("POST", "books_bill_payments", "", fmt.Sprintf(`{"date":"2026-11-10","id":%q,"paid_from":%q,"payment_method":"check","status":"posted","vendor":%q%s}`,
			payment, env.checking1000.Id, env.summit.Id, extra))}
		for position, id := range ids {
			ops = append(ops, rowOp("books_bill_payment_lines", "payment", payment, position, fmt.Sprintf(`"amount":100,"bill":%q`, id)))
		}
		_, statements := statementsOf(t, env.app, apiReq{
			method: http.MethodPost, url: "/api/batch", token: token, body: batchBody(ops...), want: http.StatusOK,
		})
		requireNoDrift(t, env.app)
		return statements
	}
	const payment, correction = "clibillpaycost1", "clibillpaycost2"
	post := postBatch(payment, "")
	corrected := postBatch(correction, fmt.Sprintf(`,"replaces":%q`, payment))
	if s := reload(t, env.app, billPaymentsCol, payment).GetString("status"); s != statusVoid {
		t.Fatalf("the corrected payment is %q, want void", s)
	}
	_, void := statementsOf(t, env.app, apiReq{
		method: http.MethodPatch, url: recordURL("books_bill_payments", correction), token: token, body: `{"status":"void"}`, want: http.StatusOK,
	})
	requireNoDrift(t, env.app)
	for _, step := range []struct {
		name       string
		statements []string
	}{{"post", post}, {"correction", corrected}, {"void", void}} {
		if n := countMatching(step.statements, isPayableBillRefresh); n != 0 {
			t.Errorf("%d statements refresh the payable rows of a bill in the %s of a bill payment of %d bills, want 0", n, step.name, bills)
		}
	}
}
