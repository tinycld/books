package books

import (
	"fmt"
	"math/big"
)

// The costing engine (the inventory costing decision, ADR 0003). It is pure: it
// reads no row and writes none. runCosting replays the moves of ONE product,
// in order, and answers the value of each move and the stock that is left.
//
// The state is a list of open layers, each a quantity still on hand and what
// it cost. The two methods differ only in how stock that comes in joins the
// list: FIFO appends a layer, average cost merges it into the one layer. A
// removal always takes from the front of the list, a part of a layer at that
// layer's unit cost, so FIFO takes the oldest stock and average cost takes the
// running average.

const (
	costingFIFO    = "fifo"
	costingAverage = "average"
)

// costMove is one stock move of a product. Qty is in hundredths of a unit:
// above zero comes in, below zero goes out, zero is a revaluation. A Given
// move carries its Value, the signed change of the stock value in cents (a
// receipt's amount, a revaluation's change). The engine prices every other
// move: a removal at the method's cost, a stock-in at the cost of the sale
// ReturnOf names (a return at original cost, returnValue), or at the last
// known unit cost when ReturnOf is empty or names no earlier removal. Document
// is the id of the document the move belongs to ("" for none): the removals
// of one document are one sale to its returns. The last known
// unit cost is that of the last move the engine priced before it: a stock-in,
// the part of a removal the layers held, or after a revaluation the average of
// the stock on hand; before any, the product's purchase cost.
type costMove struct {
	ID       string
	Qty      int64
	Given    bool
	Value    int64
	ReturnOf string
	Document string
	// Timing marks a row that changes no stock and no cost: its Value counts
	// in the stock value on its day and it prices nothing. The rows of one
	// re-cost add up to zero (stockKindRecost).
	Timing bool
}

// costLayer is stock still on hand: Qty hundredths that cost Value cents.
// MoveID is the stock-in it came from; the one layer of the average method
// names none.
type costLayer struct {
	MoveID     string
	Qty, Value int64
}

// costResult is what a replay answers. Values holds the signed change of the
// stock value of every move (a removal's is below zero: minus its cost).
// QtyAfter and ValueAfter hold the stock after each move; ValueAfter adds the
// final values, so a removal a later receipt prices again carries its new
// value there too. Layers is the open
// stock, oldest first; Qty and Value are the stock on hand, both below zero
// while the product is oversold.
type costResult struct {
	Values     map[string]int64
	QtyAfter   map[string]int64
	ValueAfter map[string]int64
	Layers     []costLayer
	Qty, Value int64
}

// The reasons a replay refuses a move.
const (
	costReasonNoStockToRevalue = "no_stock_to_revalue"
	costReasonValueBelowZero   = "value_below_zero"
	costReasonGivenRemoval     = "given_removal"
	costReasonGivenStockIn     = "given_stock_in_below_zero"
	costReasonValueTooLarge    = "value_too_large"
	// A Given removal of more than the stock on hand: no layer holds the part
	// that a later receipt would price again.
	costReasonGivenRemovalNoStock = "given_removal_no_stock"
	// A Given removal that takes the last stock at a cost other than the
	// stock's value: no stock is left to hold the difference.
	costReasonGivenRemovalValue = "given_removal_value"
)

// maxCostValue is the largest value in cents a move or the stock may hold:
// 2^53-1, the largest whole number the schema's number fields store exactly.
const maxCostValue = 9007199254740991

// costingError is a move the replay cannot price.
type costingError struct {
	MoveID, Reason string
}

func (e *costingError) Error() string {
	return fmt.Sprintf("books: stock move %s cannot be costed: %s", e.MoveID, e.Reason)
}

// costingMethod is the strategy: how stock that comes in joins the layers.
type costingMethod interface {
	receive(layers []costLayer, in costLayer) []costLayer
}

type fifoMethod struct{}

func (fifoMethod) receive(layers []costLayer, in costLayer) []costLayer {
	return append(layers, in)
}

type averageMethod struct{}

func (averageMethod) receive(layers []costLayer, in costLayer) []costLayer {
	if len(layers) == 0 {
		return []costLayer{{Qty: in.Qty, Value: in.Value}}
	}
	layers[0].Qty += in.Qty
	layers[0].Value += in.Value
	return layers
}

func costingMethodFor(name string) (costingMethod, error) {
	switch name {
	case costingFIFO:
		return fifoMethod{}, nil
	case costingAverage:
		return averageMethod{}, nil
	}
	return nil, fmt.Errorf("books: unknown costing method %q", name)
}

// mulDivRound is a × b ÷ c rounded half away from zero, with no overflow in
// the product: a value of 2^53 cents times a quantity of 10^8 hundredths does
// not fit an int64. ok is false when the result does not fit an int64. c must
// not be 0.
func mulDivRound(a, b, c int64) (q int64, ok bool) {
	num := new(big.Int).Mul(big.NewInt(a), big.NewInt(b))
	den := big.NewInt(c)
	if den.Sign() < 0 {
		num.Neg(num)
		den.Neg(den)
	}
	// Round half away from zero: add half of the divisor toward the sign.
	twice := new(big.Int).Lsh(num, 1)
	if num.Sign() < 0 {
		twice.Sub(twice, den)
	} else {
		twice.Add(twice, den)
	}
	r := new(big.Int).Quo(twice, new(big.Int).Lsh(den, 1))
	if !r.IsInt64() {
		return 0, false
	}
	return r.Int64(), true
}

// tooLarge reports a value in cents the schema cannot store.
func tooLarge(v int64) bool {
	return v > maxCostValue || v < -maxCostValue
}

// mulDiv is mulDivRound for a step of move id: a result that does not fit
// the schema refuses the move, so no later sum can wrap.
func mulDiv(id string, a, b, c int64) (int64, error) {
	q, ok := mulDivRound(a, b, c)
	if !ok || tooLarge(q) {
		return 0, &costingError{MoveID: id, Reason: costReasonValueTooLarge}
	}
	return q, nil
}

// oversold is the part of a removal that left with no stock to take: qty
// hundredths priced for now at value cents (the last known cost). The next
// stock-in fills it first and prices it again at its own unit cost.
type oversold struct {
	moveID     string
	qty, value int64
}

// costRun is the state of one replay.
type costRun struct {
	method   costingMethod
	layers   []costLayer
	deficits []oversold
	// The last known unit cost, as lastValue cents for lastQty hundredths: that
	// of the last priced move (a stock-in, the part of a removal the layers
	// held, or the stock on hand after a revaluation), else the purchase cost.
	lastValue, lastQty int64
	// The quantity each removal took, for the returns that name it.
	removed map[string]int64
	// The removals of each document, in their order, and the document of each
	// removal: a return of a sale takes from every removal of its document.
	sold  map[string][]string
	docOf map[string]string
	// What the returns before this one took back of each removal.
	returned map[string]returnedPart
	// The stock on hand, kept as each move changes it: the open layers less
	// the oversold parts (sumOnHand). A sum of every layer after every move
	// made a replay of n receipts that stay on hand read n*n/2 layers.
	qty, value int64
	out        costResult
}

// returnedPart is the quantity of a removal that returns brought back and the
// cost they came back at.
type returnedPart struct {
	qty, cost int64
}

// runCosting replays moves, which must be in their order (date, then seq),
// under method. fallbackUnitCost is the cost in cents of one unit to use
// before the product has any cost of its own (its purchase cost; 0 for none).
// It refuses, with a *costingError, a revaluation with no stock on hand or one
// that takes the stock value below zero, a Given removal with a value above
// zero, of more than the stock on hand, or that leaves a value with no stock, a
// Given stock-in with a value below zero, and a move whose value or stock
// value is beyond what the schema stores (maxCostValue).
func runCosting(method string, fallbackUnitCost int64, moves []costMove) (costResult, error) {
	m, err := costingMethodFor(method)
	if err != nil {
		return costResult{}, err
	}
	// A product's purchase cost is never below zero, and a removal priced at
	// one would add value to the stock it takes from.
	if fallbackUnitCost < 0 {
		return costResult{}, fmt.Errorf("books: fallback unit cost %d is below zero", fallbackUnitCost)
	}
	run := newCostRun(m, fallbackUnitCost)
	for _, move := range moves {
		if err := run.apply(move); err != nil {
			return costResult{}, err
		}
	}
	// After the replay, from the final values: a removal that a later stock-in
	// priced again holds its new value only now.
	var valueAfter int64
	for _, move := range moves {
		valueAfter += run.out.Values[move.ID]
		if tooLarge(valueAfter) {
			return costResult{}, &costingError{MoveID: move.ID, Reason: costReasonValueTooLarge}
		}
		run.out.ValueAfter[move.ID] = valueAfter
	}
	run.out.Layers = run.layers
	run.out.Qty, run.out.Value = run.onHand()
	return run.out, nil
}

// newCostRun is the state before the first move.
func newCostRun(method costingMethod, fallbackUnitCost int64) *costRun {
	return &costRun{
		method:    method,
		lastValue: fallbackUnitCost,
		lastQty:   100,
		removed:   map[string]int64{},
		sold:      map[string][]string{},
		docOf:     map[string]string{},
		returned:  map[string]returnedPart{},
		out: costResult{
			Values:     map[string]int64{},
			QtyAfter:   map[string]int64{},
			ValueAfter: map[string]int64{},
		},
	}
}

// apply replays one move and records the quantity on hand after it.
func (run *costRun) apply(move costMove) error {
	// Bounded before it is added anywhere, so no sum below can wrap.
	if move.Given && tooLarge(move.Value) {
		return &costingError{MoveID: move.ID, Reason: costReasonValueTooLarge}
	}
	if move.Timing {
		run.out.Values[move.ID] = move.Value
		run.out.QtyAfter[move.ID] = run.qty
		return nil
	}
	var err error
	switch {
	case move.Qty > 0:
		err = run.stockIn(move)
	case move.Qty < 0:
		err = run.remove(move)
	default:
		err = run.revalue(move)
	}
	if err != nil {
		return err
	}
	qty, value := run.onHand()
	if tooLarge(run.out.Values[move.ID]) || tooLarge(value) {
		return &costingError{MoveID: move.ID, Reason: costReasonValueTooLarge}
	}
	run.out.QtyAfter[move.ID] = qty
	return nil
}

// onHand is the stock: the open layers less the oversold parts, from the
// running totals.
func (run *costRun) onHand() (qty, value int64) {
	return run.qty, run.value
}

// sumOnHand adds the stock up from every open layer and oversold part. It is
// what the running totals must equal after every move; the tests compare them.
func (run *costRun) sumOnHand() (qty, value int64) {
	for _, l := range run.layers {
		qty += l.Qty
		value += l.Value
	}
	for _, d := range run.deficits {
		qty -= d.qty
		value -= d.value
	}
	return qty, value
}

// stockIn prices the move, fills the oversold parts with it, oldest first,
// and adds what is left as stock.
func (run *costRun) stockIn(move costMove) error {
	value := move.Value
	var err error
	switch {
	case move.Given && value < 0:
		return &costingError{MoveID: move.ID, Reason: costReasonGivenStockIn}
	case move.Given:
	case run.removed[move.ReturnOf] > 0:
		value, err = run.returnValue(move)
	default:
		value, err = mulDiv(move.ID, run.lastValue, move.Qty, run.lastQty)
	}
	if err != nil {
		return err
	}
	run.out.Values[move.ID] = value
	run.lastValue, run.lastQty = value, move.Qty

	qty := move.Qty
	for len(run.deficits) > 0 && qty > 0 {
		d := &run.deficits[0]
		take := min(qty, d.qty)
		// The proportional parts of what is left, so a whole fill is exact.
		cost, err := mulDiv(move.ID, value, take, qty)
		if err != nil {
			return err
		}
		was, err := mulDiv(move.ID, d.value, take, d.qty)
		if err != nil {
			return err
		}
		// The removal's value is minus its cost: it gives back the cost it took
		// for now and takes this stock's.
		run.out.Values[d.moveID] += was - cost
		if tooLarge(run.out.Values[d.moveID]) {
			return &costingError{MoveID: move.ID, Reason: costReasonValueTooLarge}
		}
		qty -= take
		value -= cost
		d.qty -= take
		d.value -= was
		run.qty += take
		run.value += was
		if d.qty == 0 {
			run.deficits = run.deficits[1:]
		}
	}
	if qty > 0 {
		run.layers = run.method.receive(run.layers, costLayer{MoveID: move.ID, Qty: qty, Value: value})
		run.qty += qty
		run.value += value
	}
	return nil
}

// returnValue prices a return at original cost. The return names one removal
// of the sale; it takes from every removal of that sale's document, in their
// order, what the returns before it left: a part of a removal at that
// removal's unit cost as it stands, and the last part of a removal at the
// cents that are left of it, so the returns of a whole sale add up to its
// cost. What the return holds above the sale comes back at the last known
// cost.
func (run *costRun) returnValue(move costMove) (int64, error) {
	sales := []string{move.ReturnOf}
	if doc := run.docOf[move.ReturnOf]; doc != "" {
		sales = run.sold[doc]
	}
	left := move.Qty
	var value int64
	for _, sale := range sales {
		back := run.returned[sale]
		open := run.removed[sale] - back.qty
		if left == 0 || open <= 0 {
			continue
		}
		take := min(left, open)
		cost := -run.out.Values[sale]
		part := cost - back.cost
		if take < open {
			var err error
			if part, err = mulDiv(move.ID, cost, take, run.removed[sale]); err != nil {
				return 0, err
			}
		}
		// A removal priced down since its earlier returns has no cost left.
		part = max(part, 0)
		run.returned[sale] = returnedPart{qty: back.qty + take, cost: back.cost + part}
		value += part
		left -= take
	}
	if left > 0 {
		part, err := mulDiv(move.ID, run.lastValue, left, run.lastQty)
		if err != nil {
			return 0, err
		}
		value += part
	}
	return value, nil
}

// remove takes the quantity from the front of the layers. What the layers do
// not hold leaves at the last known cost and stays oversold. A Given removal
// leaves at its own value (leaveAtGiven).
func (run *costRun) remove(move costMove) error {
	if move.Given && move.Value > 0 {
		return &costingError{MoveID: move.ID, Reason: costReasonGivenRemoval}
	}
	need := -move.Qty
	run.removed[move.ID] = need
	if move.Document != "" {
		run.docOf[move.ID] = move.Document
		run.sold[move.Document] = append(run.sold[move.Document], move.ID)
	}
	var cost, taken int64
	for need > 0 && len(run.layers) > 0 {
		l := &run.layers[0]
		take := min(need, l.Qty)
		part, err := mulDiv(move.ID, l.Value, take, l.Qty)
		if err != nil {
			return err
		}
		l.Qty -= take
		l.Value -= part
		run.qty -= take
		run.value -= part
		cost += part
		taken += take
		need -= take
		if l.Qty == 0 {
			run.layers = run.layers[1:]
		}
	}
	if move.Given {
		return run.leaveAtGiven(move, need, cost, taken)
	}
	if taken > 0 {
		run.lastValue, run.lastQty = cost, taken
	}
	if need > 0 {
		part, err := mulDiv(move.ID, run.lastValue, need, run.lastQty)
		if err != nil {
			return err
		}
		run.deficits = append(run.deficits, oversold{moveID: move.ID, qty: need, value: part})
		run.qty -= need
		run.value -= part
		cost += part
	}
	run.out.Values[move.ID] = -cost
	return nil
}

// leaveAtGiven ends a Given removal whose quantity the layers gave up at cost
// cents for taken hundredths; short is the part they did not hold. The move
// leaves at its own value, and the stock that stays takes the difference from
// the method's cost (spread), so the stock value changes by exactly the given
// value and no later replay prices the move again. A removal of more than the
// stock on hand is refused: its oversold part would be priced by the next
// receipt. One that takes the last stock must take the stock's whole value.
func (run *costRun) leaveAtGiven(move costMove, short, cost, taken int64) error {
	if short > 0 {
		return &costingError{MoveID: move.ID, Reason: costReasonGivenRemovalNoStock}
	}
	given := -move.Value
	if rest := cost - given; rest != 0 {
		if len(run.layers) == 0 {
			return &costingError{MoveID: move.ID, Reason: costReasonGivenRemovalValue}
		}
		if err := run.spread(move.ID, rest); err != nil {
			return err
		}
	}
	run.lastValue, run.lastQty = given, taken
	run.out.Values[move.ID] = move.Value
	return nil
}

// revalue changes the value of the stock on hand by the move's value (spread).
func (run *costRun) revalue(move costMove) error {
	var qty int64
	for _, l := range run.layers {
		qty += l.Qty
	}
	if qty == 0 || len(run.deficits) > 0 {
		return &costingError{MoveID: move.ID, Reason: costReasonNoStockToRevalue}
	}
	if err := run.spread(move.ID, move.Value); err != nil {
		return err
	}
	run.out.Values[move.ID] = move.Value
	_, value := run.onHand()
	run.lastValue, run.lastQty = value, qty
	return nil
}

// spread spreads change cents over the open layers: an increase by their
// quantity, a decrease by their value. The last layer takes the rest, so the
// layers change by exactly change. By value, a layer gives at most what it
// holds, so no layer goes below zero unless the stock does, and the outcome is
// the same under both methods. The layers must hold a quantity.
func (run *costRun) spread(id string, change int64) error {
	var qty, total int64
	for _, l := range run.layers {
		qty += l.Qty
		total += l.Value
	}
	if total+change < 0 {
		return &costingError{MoveID: id, Reason: costReasonValueBelowZero}
	}
	weightOf := func(l costLayer) int64 { return l.Qty }
	weightLeft := qty
	if change < 0 {
		weightOf = func(l costLayer) int64 { return l.Value }
		weightLeft = total
	}
	left := change
	for i := range run.layers {
		l := &run.layers[i]
		weight := weightOf(*l)
		// A layer that holds no value takes no part of a decrease; after the
		// last one that does, nothing is left to spread and no weight is left.
		if weight == 0 {
			continue
		}
		part, err := mulDiv(id, left, weight, weightLeft)
		if err != nil {
			return err
		}
		l.Value += part
		run.value += part
		left -= part
		weightLeft -= weight
	}
	return nil
}
