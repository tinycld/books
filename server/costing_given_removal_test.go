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

// The difference between the method's cost and the given value spreads over
// the open layers: an increase by layer quantity, a decrease by layer value,
// and the last layer takes the rest. The expected layers are worked by hand.
func TestRunCosting_AGivenRemovalSpreadsPerLayer(t *testing.T) {
	// Three layers of 10 units: 10.00, 20.00 and 40.00. A removal of 5 units
	// takes 5.00 from the first layer under FIFO and 11.67 under average cost
	// (7000 x 500 / 3000).
	receipts := []costMove{in("r1", 10, 1000), in("r2", 10, 2000), in("r3", 10, 4000)}
	cases := []struct {
		name    string
		given   int64
		fifo    []costLayer
		average []costLayer
	}{
		{
			// FIFO: +199 over quantities 500, 1000, 1000: 40 (39.8), 80 (79.5), 79.
			// Average: 5833 + (1167 - 301).
			name:  "a smaller cost spreads the difference up by quantity",
			given: 301,
			fifo: []costLayer{
				{MoveID: "r1", Qty: 500, Value: 540},
				{MoveID: "r2", Qty: 1000, Value: 2080},
				{MoveID: "r3", Qty: 1000, Value: 4079},
			},
			average: []costLayer{{Qty: 2500, Value: 6699}},
		},
		{
			// FIFO: -200 over values 500, 2000, 4000: -15 (15.38), -62 (61.67), -123.
			// Average: 5833 + (1167 - 700).
			name:  "a larger cost spreads the difference down by value",
			given: 700,
			fifo: []costLayer{
				{MoveID: "r1", Qty: 500, Value: 485},
				{MoveID: "r2", Qty: 1000, Value: 1938},
				{MoveID: "r3", Qty: 1000, Value: 3877},
			},
			average: []costLayer{{Qty: 2500, Value: 6300}},
		},
	}
	for _, tc := range cases {
		moves := append(append([]costMove{}, receipts...), givenOut("s1", 5, tc.given))
		for method, want := range map[string][]costLayer{costingFIFO: tc.fifo, costingAverage: tc.average} {
			t.Run(tc.name+"/"+method, func(t *testing.T) {
				got, err := runCosting(method, 0, moves)
				if err != nil {
					t.Fatal(err)
				}
				if !reflect.DeepEqual(got.Layers, want) {
					t.Errorf("layers = %v, want %v", got.Layers, want)
				}
				if got.Value != 7000-tc.given || got.Qty != 2500 {
					t.Errorf("on hand = %d for %d, want 2500 for %d", got.Qty, got.Value, 7000-tc.given)
				}
				if got.Values["s1"] != -tc.given {
					t.Errorf("s1 = %d, want %d", got.Values["s1"], -tc.given)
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
