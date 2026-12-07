package books

import (
	"fmt"
	"maps"
	"slices"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/dbx"
)

// A correction can change the cash basis of a closed period while every entry
// it writes is dated in an open one. A payment brings a document's lines back
// on the payment's date (paymentShareRows), and a payment may be dated before
// its document: an invoice of July paid in June counts in June. The correction
// takes over the original's payments, so its lines come back on those dates in
// place of the original's. When that changes an amount of a closed month, the
// correction is a write into the closed period, and the close-date rule of
// every other write applies to it (closeOverrideFor).

// msgCorrectionClosedCash is the refusal of a correction that changes the
// cash basis of a closed month: the close date, the document and the first
// month it changes.
const msgCorrectionClosedCash = "The books are closed through %s, and this edit of %s changes cash-basis amounts in %s. Ask a Books admin for a close-date override."

// closedCashGuard holds the cash-basis amounts an original had in the closed
// period before its correction posted.
type closedCashGuard struct {
	deferral cashDeferral
	settings settings
	before   map[closedCashKey]int64
}

// closedCashKey names one amount of the closed period: the month, and what the
// amount is of (an account with its party, or a figure of a tax component).
type closedCashKey struct {
	Month, Account, Customer, Vendor, Component, Figure string
}

// guardClosedCash reads the original's cash-basis amounts of the closed
// period, before the correction's Replace step moves its payments. It answers
// nil when nothing can change: no original, a kind that is not deferred, or a
// book with no close date.
func guardClosedCash(tx core.App, collection string, original *core.Record) (*closedCashGuard, error) {
	if original == nil {
		return nil, nil
	}
	d, ok := cashDeferralOf(collection)
	if !ok {
		return nil, nil
	}
	s, err := loadSettings(tx, original.GetString(bookField))
	if err != nil || s.CloseDate == "" {
		return nil, err
	}
	before, err := closedCashAmounts(tx, d, s.CloseDate, original.Id)
	if err != nil {
		return nil, err
	}
	return &closedCashGuard{deferral: d, settings: s, before: before}, nil
}

// check runs after the cash-basis rows of the original and its correction
// are rebuilt. The two documents together must hold the amounts the original
// held in the closed period, or the actor must hold a close-date override.
// name is how the refusal names the document.
func (g *closedCashGuard) check(tx core.App, original, correction *core.Record, actor, name string, now time.Time) error {
	if g == nil {
		return nil
	}
	after, err := closedCashAmounts(tx, g.deferral, g.settings.CloseDate, original.Id, correction.Id)
	if err != nil {
		return err
	}
	month := firstChangedMonth(g.before, after)
	if month == "" {
		return nil
	}
	_, closed, err := closeOverrideFor(tx, g.settings, actor, g.settings.CloseDate, now)
	if err != nil || !closed {
		return err
	}
	return refuse(msgCorrectionClosedCash, g.settings.CloseDate, name, month)
}

// firstChangedMonth is the earliest month with an amount that differs between
// before and after, "" when none does.
func firstChangedMonth(before, after map[closedCashKey]int64) string {
	var months []string
	for k, v := range before {
		if after[k] != v {
			months = append(months, k.Month)
		}
	}
	for k, v := range after {
		if before[k] != v {
			months = append(months, k.Month)
		}
	}
	if len(months) == 0 {
		return ""
	}
	return slices.Min(months)
}

// closedCashAmounts adds the stored cash-basis rows of the documents dated on
// or before closeDate: debit − credit per month, account and party, and the
// three figures of the tax rows per month and component. An amount of zero is
// left out, so a row that nets to nothing is no change.
func closedCashAmounts(tx core.App, d cashDeferral, closeDate string, docIDs ...string) (map[closedCashKey]int64, error) {
	ids := make([]any, len(docIDs))
	for i, id := range docIDs {
		ids[i] = id
	}
	closed := dbx.And(dbx.In(d.Kind, ids...), dbx.NewExp("date <= {:close}", dbx.Params{"close": closeDate}))
	out := map[closedCashKey]int64{}

	var lines []struct {
		closedCashKey
		Net int64 `db:"net"`
	}
	err := tx.DB().Select("substr(date, 1, 7) AS month", "account", "customer", "vendor", "CAST(SUM(debit - credit) AS INTEGER) AS net").
		From(cashLinesCollection).Where(closed).GroupBy("month", "account", "customer", "vendor").All(&lines)
	if err != nil {
		return nil, fmt.Errorf("books: read the closed-period cash-basis rows of %s: %w", d.Kind, err)
	}
	for _, l := range lines {
		out[l.closedCashKey] = l.Net
	}
	if d.TaxLines == "" {
		maps.DeleteFunc(out, func(_ closedCashKey, v int64) bool { return v == 0 })
		return out, nil
	}

	var taxes []struct {
		Month     string `db:"month"`
		Component string `db:"component"`
		Gross     int64  `db:"gross"`
		Taxable   int64  `db:"taxable"`
		Amount    int64  `db:"amount"`
	}
	err = tx.DB().Select("substr(date, 1, 7) AS month", "component",
		"CAST(SUM(gross_amount) AS INTEGER) AS gross", "CAST(SUM(taxable_amount) AS INTEGER) AS taxable", "CAST(SUM(amount) AS INTEGER) AS amount").
		From(cashTaxLinesCollection).Where(closed).GroupBy("month", "component").All(&taxes)
	if err != nil {
		return nil, fmt.Errorf("books: read the closed-period cash-basis tax rows of %s: %w", d.Kind, err)
	}
	for _, x := range taxes {
		key := closedCashKey{Month: x.Month, Component: x.Component}
		for figure, v := range map[string]int64{"gross": x.Gross, "taxable": x.Taxable, "tax": x.Amount} {
			key.Figure = figure
			out[key] = v
		}
	}
	maps.DeleteFunc(out, func(_ closedCashKey, v int64) bool { return v == 0 })
	return out, nil
}
