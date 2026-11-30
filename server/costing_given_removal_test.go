package books

import (
	"errors"
	"reflect"
	"testing"
)

// givenOut is a removal of units that leaves at cost cents, whatever the
// costing method says: an imported sale at the cost its old books recorded.
func givenOut(id string, units, cost int64) costMove {
	return costMove{ID: id, Qty: -units * 100, Given: true, Value: -cost}
}

func TestRunCosting_AGivenRemovalLeavesAtItsValue(t *testing.T) {
	cases := []struct {
		name    string
		moves   []costMove
		fifo    wantCost
		average wantCost
	}{
		{
			// FIFO would take 10.00 and average cost 15.00; the move says 12.00.
			name:  "the stock that stays takes the difference from the method's cost",
			moves: []costMove{in("r1", 10, 1000), in("r2", 10, 2000), givenOut("s1", 10, 1200)},
			fifo: wantCost{
				values: map[string]int64{"r1": 1000, "r2": 2000, "s1": -1200},
				layers: []costLayer{{MoveID: "r2", Qty: 1000, Value: 1800}},
				qty:    1000, value: 1800,
			},
			average: wantCost{
				values: map[string]int64{"r1": 1000, "r2": 2000, "s1": -1200},
				layers: []costLayer{{Qty: 1000, Value: 1800}},
				qty:    1000, value: 1800,
			},
		},
		{
			name:  "a given cost of zero leaves the whole value on the stock that stays",
			moves: []costMove{in("r1", 4, 400), givenOut("s1", 1, 0)},
			fifo: wantCost{
				values: map[string]int64{"r1": 400, "s1": 0},
				layers: []costLayer{{MoveID: "r1", Qty: 300, Value: 400}},
				qty:    300, value: 400,
			},
			average: wantCost{
				values: map[string]int64{"r1": 400, "s1": 0},
				layers: []costLayer{{Qty: 300, Value: 400}},
				qty:    300, value: 400,
			},
		},
		{
			name:  "the last stock leaves at the stock's whole value",
			moves: []costMove{in("r1", 3, 1000), givenOut("s1", 1, 333), givenOut("s2", 2, 667)},
			fifo: wantCost{
				values: map[string]int64{"r1": 1000, "s1": -333, "s2": -667},
				layers: []costLayer{},
			},
			average: wantCost{
				values: map[string]int64{"r1": 1000, "s1": -333, "s2": -667},
				layers: []costLayer{},
			},
		},
		{
			// The return takes the unit cost of the removal it names: 12.00 for
			// 10 units, so 2 units come back at 2.40.
			name:  "a return of a given removal comes back at the given unit cost",
			moves: []costMove{in("r1", 10, 1000), in("r2", 10, 2000), givenOut("s1", 10, 1200), back("c1", 2, "s1")},
			fifo: wantCost{
				values: map[string]int64{"r1": 1000, "r2": 2000, "s1": -1200, "c1": 240},
				layers: []costLayer{{MoveID: "r2", Qty: 1000, Value: 1800}, {MoveID: "c1", Qty: 200, Value: 240}},
				qty:    1200, value: 2040,
			},
			average: wantCost{
				values: map[string]int64{"r1": 1000, "r2": 2000, "s1": -1200, "c1": 240},
				layers: []costLayer{{Qty: 1200, Value: 2040}},
				qty:    1200, value: 2040,
			},
		},
	}
	for _, tc := range cases {
		for method, want := range map[string]wantCost{costingFIFO: tc.fifo, costingAverage: tc.average} {
			t.Run(tc.name+"/"+method, func(t *testing.T) {
				got, err := runCosting(method, 0, tc.moves)
				if err != nil {
					t.Fatal(err)
				}
				if !reflect.DeepEqual(got.Values, want.values) {
					t.Errorf("values = %v, want %v", got.Values, want.values)
				}
				if len(got.Layers) != len(want.layers) || (len(want.layers) > 0 && !reflect.DeepEqual(got.Layers, want.layers)) {
					t.Errorf("layers = %v, want %v", got.Layers, want.layers)
				}
				if got.Qty != want.qty || got.Value != want.value {
					t.Errorf("on hand = %d for %d, want %d for %d", got.Qty, got.Value, want.qty, want.value)
				}
			})
		}
	}
}

// A replay with a later, back-dated receipt does not price a given removal
// again: its value is the move's own.
func TestRunCosting_AReplayKeepsAGivenRemovalsValue(t *testing.T) {
	for _, method := range []string{costingFIFO, costingAverage} {
		before, err := runCosting(method, 0, []costMove{in("r1", 10, 1000), givenOut("s1", 4, 500)})
		if err != nil {
			t.Fatal(err)
		}
		after, err := runCosting(method, 0, []costMove{in("r0", 10, 9000), in("r1", 10, 1000), givenOut("s1", 4, 500)})
		if err != nil {
			t.Fatal(err)
		}
		if before.Values["s1"] != -500 || after.Values["s1"] != -500 {
			t.Errorf("%s: s1 is worth %d, then %d after a back-dated receipt, want -500 both times", method, before.Values["s1"], after.Values["s1"])
		}
		if after.Value != 9500 {
			t.Errorf("%s: the stock is worth %d, want 9500", method, after.Value)
		}
	}
}

func TestRunCosting_GivenRemovalRefusals(t *testing.T) {
	cases := []struct {
		name   string
		moves  []costMove
		move   string
		reason string
	}{
		{"a value above zero", []costMove{in("r1", 2, 200), {ID: "x1", Qty: -100, Given: true, Value: 5}}, "x1", costReasonGivenRemoval},
		{"no stock at all", []costMove{givenOut("x1", 1, 5)}, "x1", costReasonGivenRemovalNoStock},
		{"more than the stock on hand", []costMove{in("r1", 2, 200), givenOut("x1", 3, 300)}, "x1", costReasonGivenRemovalNoStock},
		{"while oversold", []costMove{out("s1", 1), givenOut("x1", 1, 5)}, "x1", costReasonGivenRemovalNoStock},
		{"the last stock at less than its value", []costMove{in("r1", 2, 200), givenOut("x1", 2, 150)}, "x1", costReasonGivenRemovalValue},
		{"the last stock at more than its value", []costMove{in("r1", 2, 200), givenOut("x1", 2, 250)}, "x1", costReasonGivenRemovalValue},
		{"a cost above the value of all the stock", []costMove{in("r1", 2, 200), givenOut("x1", 1, 250)}, "x1", costReasonValueBelowZero},
	}
	for _, tc := range cases {
		for _, method := range []string{costingFIFO, costingAverage} {
			t.Run(tc.name+"/"+method, func(t *testing.T) {
				_, err := runCosting(method, 0, tc.moves)
				var refused *costingError
				if !errors.As(err, &refused) {
					t.Fatalf("err = %v, want a costingError", err)
				}
				if refused.MoveID != tc.move || refused.Reason != tc.reason {
					t.Errorf("refused %s for %s, want %s for %s", refused.MoveID, refused.Reason, tc.move, tc.reason)
				}
			})
		}
	}
}
