package books

import (
	"fmt"
	"net/http"
	"testing"

	"github.com/pocketbase/dbx"
)

// A decrease that gives its value (value_given) leaves at that value, whatever
// the costing method says: an import writes it, with the cost QuickBooks
// recorded for the sale. The entry posts the given value, and the stock that
// stays holds the rest.
func TestAdjustmentGivenDecrease_LeavesAtItsValueUnderBothMethods(t *testing.T) {
	eachCostingMethod(t, func(t *testing.T, se *stockEnv, method string) {
		se.mustAdjust(t, "2026-07-01", se.stockIn(10, 1000))
		se.mustAdjust(t, "2026-07-02", se.stockIn(10, 2000))
		out := se.mustAdjust(t, "2026-07-03", adjustmentLineInput{Product: se.widget.Id, Quantity: -10, Value: -1200, ValueGiven: true})
		requireEntryLines(t, se.app, out.GetString("entry"),
			entryLine{account: se.asset.Id, credit: 1200},
			entryLine{account: se.shrinkage(t).Id, debit: 1200},
		)
		requireOnHand(t, se.app, se.widget, 10, 1800)
	})
}

// A back-dated receipt replays the product; the given decrease keeps its value
// and Books posts no re-cost for it.
func TestAdjustmentGivenDecrease_AReplayDoesNotCostItAgain(t *testing.T) {
	eachCostingMethod(t, func(t *testing.T, se *stockEnv, method string) {
		se.mustAdjust(t, "2026-07-02", se.stockIn(10, 1000))
		out := se.mustAdjust(t, "2026-07-03", adjustmentLineInput{Product: se.widget.Id, Quantity: -4, Value: -500, ValueGiven: true})
		se.mustAdjust(t, "2026-07-01", se.stockIn(10, 9000))
		requireEntryLines(t, se.app, out.GetString("entry"),
			entryLine{account: se.asset.Id, credit: 500},
			entryLine{account: se.shrinkage(t).Id, debit: 500},
		)
		requireOnHand(t, se.app, se.widget, 16, 9500)
		recosts, err := se.app.CountRecords(inventoryAdjustmentsCollection, dbx.HashExp{"kind": adjustmentKindRecost})
		if err != nil {
			t.Fatal(err)
		}
		if recosts != 0 {
			t.Errorf("%d re-cost adjustments after the back-dated receipt, want none", recosts)
		}
	})
}

// A decrease with value 0 takes the method's cost whatever value_given says,
// as before this rule: the command line keeps a stored value_given when a line
// of free stock is edited to a decrease.
func TestAdjustmentGivenDecrease_AValueOfZeroTakesTheMethodsCost(t *testing.T) {
	eachCostingMethod(t, func(t *testing.T, se *stockEnv, method string) {
		se.mustAdjust(t, "2026-07-01", se.stockIn(10, 1000))
		out := se.mustAdjust(t, "2026-07-02", adjustmentLineInput{Product: se.widget.Id, Quantity: -4, ValueGiven: true})
		requireEntryLines(t, se.app, out.GetString("entry"),
			entryLine{account: se.asset.Id, credit: 400},
			entryLine{account: se.shrinkage(t).Id, debit: 400},
		)
		requireOnHand(t, se.app, se.widget, 6, 600)
	})
}

func TestAdjustmentGivenDecrease_Refusals(t *testing.T) {
	se := newStockEnv(t)
	se.mustAdjust(t, "2026-07-01", se.stockIn(2, 200))
	cases := []struct {
		name string
		line adjustmentLineInput
		want string
	}{
		{"a value above 0", adjustmentLineInput{Product: se.widget.Id, Quantity: -1, Value: 100, ValueGiven: true}, "Line 1: A quantity decrease cannot have a value above 0."},
		{"a value nobody gave", adjustmentLineInput{Product: se.widget.Id, Quantity: -1, Value: -100}, "Line 1: A quantity decrease takes its cost from the costing method."},
		{"more than the stock", adjustmentLineInput{Product: se.widget.Id, Quantity: -3, Value: -300, ValueGiven: true}, "Widget has less stock on 2026-07-02 than the quantity that leaves at a given cost."},
		{"the last stock at another value", adjustmentLineInput{Product: se.widget.Id, Quantity: -2, Value: -150, ValueGiven: true}, "The last stock of Widget leaves on 2026-07-02 at a cost other than the stock's value."},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			_, err := se.adjust("2026-07-02", tc.line)
			requireRefused(t, err, tc.want)
			requireOnHand(t, se.app, se.widget, 2, 200)
		})
	}
}

// The line guard takes a given decrease in a person's request and still refuses
// a decrease with a value nobody gave.
func TestAdjustmentGivenDecrease_TheLineGuardTakesIt(t *testing.T) {
	se := newAdjustmentEnv(t)
	draft := se.draftAdjustment(t, "2026-07-01")
	if _, err := se.adjustmentLine(draft, 0, adjustmentLineInput{Product: se.widget.Id, Quantity: -2, Value: -100, ValueGiven: true}); err != nil {
		t.Fatalf("save a given decrease: %v", err)
	}
	_, err := se.adjustmentLine(draft, 1, adjustmentLineInput{Product: se.widget.Id, Quantity: -2, Value: 100, ValueGiven: true})
	requireFieldRefusal(t, err, "value", "A quantity decrease cannot have a value above 0.")
}

// Over REST, as the import writes it: a draft, its lines, then the post.
func TestAdjustmentGivenDecrease_OverREST(t *testing.T) {
	e := newValueGivenEnv(t)
	rest := newRestClient(t, e.app)
	code, body := rest.send(t, e.users.bookkeeper, http.MethodPost, adjustmentsURL, draftBody(""))
	if code != http.StatusOK {
		t.Fatalf("create the draft: %d %s", code, body)
	}
	id := recordIDOf(t, body)
	line := fmt.Sprintf(`{"adjustment":%q,"product":%q,"quantity":-4,"value":-700,"value_given":true,"position":0}`, id, e.widget.Id)
	code, body = rest.send(t, e.users.bookkeeper, http.MethodPost, adjustmentLinesURL, line)
	if code != http.StatusOK {
		t.Fatalf("create the line: %d %s", code, body)
	}
	lineID := recordIDOf(t, body)
	if code, body := rest.send(t, e.users.bookkeeper, http.MethodPatch, adjustmentsURL+"/"+id, `{"status":"posted"}`); code != http.StatusOK {
		t.Fatalf("post the adjustment: %d %s", code, body)
	}
	requireLineMoveValue(t, e, id, lineID, -700, "4 out at a given 7.00")
	requireOnHand(t, e.app, e.widget, 6, 300)
}
