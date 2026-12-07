package books

import (
	"strings"
	"testing"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/dbx"
)

// closedCashOf is the cash-basis net (debit − credit) of account over the days
// up to closeDate: its posted journal lines plus its cash-basis rows.
func closedCashOf(t testing.TB, app core.App, account *core.Record, closeDate string) int {
	t.Helper()
	var row struct {
		Net int `db:"net"`
	}
	err := app.DB().NewQuery(`
		SELECT CAST(COALESCE(SUM(net), 0) AS INTEGER) AS net FROM (
			SELECT debit - credit AS net FROM books_journal_lines WHERE posted = 1 AND account = {:a} AND date <= {:d}
			UNION ALL
			SELECT debit - credit AS net FROM books_cash_basis_lines WHERE account = {:a} AND date <= {:d}
		)`).Bind(dbx.Params{"a": account.Id, "d": closeDate}).One(&row)
	if err != nil {
		t.Fatal(err)
	}
	return row.Net
}

// correctionOn saves a draft correction of original dated date with one line
// of cents of product.
func correctionOn(t *testing.T, b arBook, original, product *core.Record, date string, cents int64) *core.Record {
	t.Helper()
	draft, err := newInvoice(b.app, b.docs.customer, map[string]any{"date": date, "due_date": date, "replaces": original.Id})
	if err != nil {
		t.Fatalf("save the correction draft: %v", err)
	}
	mkInvoiceLine(t, b.app, draft, 0, item(product, 1, cents, false))
	return draft
}

// otherService is a service on its own income account, 4200.
func otherService(t *testing.T, b arBook) (product, account *core.Record) {
	t.Helper()
	account = mkNumberedAccount(t, b.app, "Separate income", "4200", "income", "service_income")
	product, err := newProduct(b.app, map[string]any{"type": "service", "name": "Other service", "income_account": account.Id})
	if err != nil {
		t.Fatal(err)
	}
	return product, account
}

// A July invoice paid in June counts in June on the cash basis. With June
// closed, a correction that moves the invoice to another income account would
// move June's revenue, so it needs a close-date override.
func TestInvoiceCorrection_ClosedMonthCashNeedsAnOverride(t *testing.T) {
	b := newARBook(t)
	original := arInvoice(t, b, b.docs.customer, "2026-07-01", "2026-07-01", 10000)
	arPayment(t, b, b.docs.customer, "2026-06-25", 10000, map[string]int{original.Id: 10000})
	setCloseDate(t, b.app, defaultBookID(t, b.app), "2026-06-30")
	other, otherIncome := otherService(t, b)
	oldJune, newJune := closedCashOf(t, b.app, b.income, "2026-06-30"), closedCashOf(t, b.app, otherIncome, "2026-06-30")
	if oldJune != -10000 || newJune != 0 {
		t.Fatalf("June cash-basis income = %d and %d, want -10000 and 0", oldJune, newJune)
	}

	draft := correctionOn(t, b, original, other, "2026-07-01", 10000)
	err := postInvoiceAs(b.app, draft.Id, b.docs.users.bookkeeper.Id)
	if err == nil || !strings.Contains(err.Error(), "closed through 2026-06-30") || !strings.Contains(err.Error(), "close-date override") {
		t.Fatalf("post of the correction = %v, want the closed-period refusal", err)
	}
	if got := closedCashOf(t, b.app, b.income, "2026-06-30"); got != oldJune {
		t.Errorf("after the refusal June income on the old account = %d, want %d", got, oldJune)
	}
	if got := closedCashOf(t, b.app, otherIncome, "2026-06-30"); got != newJune {
		t.Errorf("after the refusal June income on the new account = %d, want %d", got, newJune)
	}
	if s := reload(t, b.app, "books_invoices", original.Id).GetString("status"); s != statusPosted {
		t.Errorf("the original is %s after the refusal, want posted", s)
	}
	requireNoCashDrift(t, b.app)

	grantOverride(t, b.app, defaultBookID(t, b.app), b.docs.users.bookkeeper, time.Now().Add(time.Hour))
	mustPostInvoice(t, b.app, draft.Id, b.docs.users.bookkeeper.Id)
	if got := closedCashOf(t, b.app, otherIncome, "2026-06-30"); got != -10000 {
		t.Errorf("with an override June income on the new account = %d, want -10000", got)
	}
	requireNoCashDrift(t, b.app)
	requireNoDrift(t, b.app)
}

// A part payment in the closed month: a correction that keeps each account's
// June amount posts with no override; one that changes it does not.
func TestInvoiceCorrection_ClosedMonthCashOfAPartPayment(t *testing.T) {
	b := newARBook(t)
	original := arInvoice(t, b, b.docs.customer, "2026-07-01", "2026-07-01", 10000)
	arPayment(t, b, b.docs.customer, "2026-06-25", 4000, map[string]int{original.Id: 4000})
	setCloseDate(t, b.app, defaultBookID(t, b.app), "2026-06-30")
	other, _ := otherService(t, b)
	actor := b.docs.users.bookkeeper.Id

	moved := correctionOn(t, b, original, other, "2026-07-01", 10000)
	if err := postInvoiceAs(b.app, moved.Id, actor); err == nil || !strings.Contains(err.Error(), "closed through 2026-06-30") {
		t.Fatalf("a correction to another account = %v, want the closed-period refusal", err)
	}
	if err := b.app.Delete(reload(t, b.app, "books_invoices", moved.Id)); err != nil {
		t.Fatalf("delete the refused draft: %v", err)
	}

	// The same account and a larger total: June keeps the 40.00 it received.
	larger := correctionOn(t, b, original, b.docs.service, "2026-07-01", 12000)
	mustPostInvoice(t, b.app, larger.Id, actor)
	if got := closedCashOf(t, b.app, b.income, "2026-06-30"); got != -4000 {
		t.Errorf("June income after a correction on the same account = %d, want -4000", got)
	}
	requireNoCashDrift(t, b.app)
}

// A correction of an invoice with no payment in the closed period needs no
// override, whatever it changes.
func TestInvoiceCorrection_OpenMonthCashNeedsNoOverride(t *testing.T) {
	b := newARBook(t)
	original := arInvoice(t, b, b.docs.customer, "2026-07-01", "2026-07-01", 10000)
	arPayment(t, b, b.docs.customer, "2026-07-05", 10000, map[string]int{original.Id: 10000})
	setCloseDate(t, b.app, defaultBookID(t, b.app), "2026-06-30")
	other, otherIncome := otherService(t, b)

	mustPostInvoice(t, b.app, correctionOn(t, b, original, other, "2026-07-01", 10000).Id, b.docs.users.bookkeeper.Id)
	if got := cashNet(t, b.app)[otherIncome.Id]; got != -10000 {
		t.Errorf("cash-basis income on the new account = %d, want -10000", got)
	}
	requireNoCashDrift(t, b.app)
}

// A bill of July paid in June: with June closed, a correction that moves the
// bill to another expense account needs a close-date override too.
func TestBillCorrection_ClosedMonthCashNeedsAnOverride(t *testing.T) {
	bp := newBillPayEnv(t)
	office := mkNumberedAccount(t, bp.app, "Office Expenses", "6100", "expense", "office_general")
	original := bp.postedBillOn(t, bp.summit, "2026-07-01", billAmount{bp.software, 10000})
	bp.payOn(t, bp.summit, "2026-06-25", payLine{original, 10000})
	setCloseDate(t, bp.app, defaultBookID(t, bp.app), "2026-06-30")
	actor := bp.users.bookkeeper.Id

	draft := mkBill(t, bp.app, bp.summit, map[string]any{"date": "2026-07-01", "due_date": "2026-07-01", "replaces": original.Id})
	mkBillLine(t, bp.app, draft, 0, accountLine(office, 10000))
	err := postBillAs(bp.app, draft.Id, actor)
	if err == nil || !strings.Contains(err.Error(), "closed through 2026-06-30") {
		t.Fatalf("post of the correction = %v, want the closed-period refusal", err)
	}
	if got := closedCashOf(t, bp.app, bp.software, "2026-06-30"); got != 10000 {
		t.Errorf("after the refusal June expense on the old account = %d, want 10000", got)
	}

	grantOverride(t, bp.app, defaultBookID(t, bp.app), bp.users.bookkeeper, time.Now().Add(time.Hour))
	mustPostBill(t, bp.app, draft.Id, actor)
	if got := closedCashOf(t, bp.app, office, "2026-06-30"); got != 10000 {
		t.Errorf("with an override June expense on the new account = %d, want 10000", got)
	}
	requireNoCashDrift(t, bp.app)
}
