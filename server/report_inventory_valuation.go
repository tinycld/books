package books

import "tinycld.org/core/reports"

// The inventory valuation reports (inventory-reports spec §3.1 to §3.3,
// §3.6): Inventory Valuation Summary (the stock of each item as of a day) and
// Inventory Valuation Detail (each stock move of a period, with the quantity
// and the value after it). Both read books.stock_moves: every figure is a sum
// of the quantity and value the costing method stored on the moves, so the
// reports price nothing. Paths start at a stock move.

// The keys name the two shipped reports for good.
const (
	inventoryValuationSummaryKey = "books.inventory_valuation_summary"
	inventoryValuationDetailKey  = "books.inventory_valuation_detail"
)

// inventoryValuationSummaryReport is the Inventory Valuation Summary Books
// ships. Like every Books shipped report it is unpublished, and Books shares
// it with every Books reader (report_shares.go). It is live: it reads the
// stock moves and the products, not the journal lines.
func inventoryValuationSummaryReport() reports.Shipped {
	return reports.Shipped{
		Key:         inventoryValuationSummaryKey,
		Title:       "Inventory Valuation Summary",
		Description: "Quantity and value of the stock of each item, as of a day.",
		Spec:        mustJSON(inventoryValuationSummarySpec()),
		Revision:    1,
		Unpublished: true,
	}
}

// inventoryValuationDetailReport is the Inventory Valuation Detail Books
// ships, unpublished, shared and live as the Summary. Register it before the
// Summary: the Summary's Asset value drills into it, and core checks a drill
// against its target's params.
func inventoryValuationDetailReport() reports.Shipped {
	return reports.Shipped{
		Key:         inventoryValuationDetailKey,
		Title:       "Inventory Valuation Detail",
		Description: "Each stock movement of each item in a period, with the quantity and the value after it.",
		Spec:        mustJSON(inventoryValuationDetailSpec()),
		Revision:    1,
		Unpublished: true,
	}
}

// ivItem is the move's item, the key of the byItem level and of the Item
// param's filter.
func ivItem() reports.Path { return reports.Path{{Link: "product"}} }

// ivRec reads a field of the byItem group's record (the item).
func ivRec(names ...string) *reports.Node { return rec("byItem", names...) }

// inventoryItemsParam is the Item param of both reports: any number of
// Inventory items, inactive ones included, labelled "<code> · <name>" (the
// name alone with no code) and listed by name. The document header names the
// picks ("Item: MAIL-6X9 · Bubble mailers, 6 x 9 in").
func inventoryItemsParam() reports.ParamDef {
	return reports.ParamDef{
		ID: "items", Type: reports.ParamChoice, Label: "Item", Multiple: true,
		Header: "Item: {label}",
		OptionsFrom: &reports.OptionsFrom{
			Source:       "books.products",
			Value:        path("id"),
			LabelFormula: inventoryItemCodeName(fld),
			Order:        path("name"),
			Where:        op("eq", fld("type"), lit("inventory")),
		},
	}
}

// inventoryItemCodeName is "<code> · <name>", or the name alone when the item
// has no code. read reads a field of the item.
func inventoryItemCodeName(read func(names ...string) *reports.Node) *reports.Node {
	return op("if",
		op("isEmpty", read("code")),
		read("name"),
		op("concat", read("code"), lit(" · "), read("name")),
	)
}

// inventoryItemLabel is an item's row label (spec §3.1): the code and name,
// with " (inactive)" after an inactive item. The suffix keeps the mark in
// exports and screen readers, which do not read the muted tone.
func inventoryItemLabel(read func(names ...string) *reports.Node) *reports.Node {
	return op("concat",
		inventoryItemCodeName(read),
		op("if", op("eq", read("inactive"), lit(true)), lit(" (inactive)"), lit("")),
	)
}

// stockMoveTransaction is a move's Transaction (spec §3.3): "Opening stock"
// for an opening move, else the word of the move's document type
// (stockMoveSourceOptions) and the document's number, the word alone when the
// document has no number. A source with no word has no text.
func stockMoveTransaction() *reports.Node {
	var args []*reports.Node
	for _, o := range stockMoveSourceOptions() {
		args = append(args, op("eq", fld("source"), lit(o.Value)), lit(o.Label))
	}
	word := op("case", append(args, lit(nil))...)
	number := op("if",
		op("isEmpty", fld("document_number")),
		lit(""),
		op("concat", lit(" "), fld("document_number")),
	)
	return op("case",
		op("eq", fld("kind"), lit(stockKindOpening)), lit("Opening stock"),
		op("isEmpty", word), lit(nil),
		op("concat", word, number),
	)
}

// stockMoveDocumentKinds are the collections a stock move's source names,
// each with the doc type entry_routes.json keys its screen by.
func stockMoveDocumentKinds() []struct{ collection, docType string } {
	return []struct{ collection, docType string }{
		{invoiceKind.Collection, invoiceKind.DocType},
		{salesReceiptKind.Collection, salesReceiptKind.DocType},
		{creditMemoKind.Collection, creditMemoKind.DocType},
		{refundReceiptKind.Collection, refundReceiptKind.DocType},
		{billKind.Collection, billKind.DocType},
		{expenseKind.Collection, expenseKind.DocType},
		{vendorCreditKind.Collection, vendorCreditKind.DocType},
		{inventoryAdjustmentsCollection, docTypeInventoryAdjustment},
	}
}

// stockMoveOpenPath is the path a move row opens (spec §3.6): the read view
// of the move's document, by its source collection and id; an opening move's
// document is its opening adjustment. A source with no screen has no path.
func stockMoveOpenPath() *reports.Node {
	var args []*reports.Node
	for _, k := range stockMoveDocumentKinds() {
		route, ok := entryRoutes[k.docType]
		if !ok {
			continue
		}
		args = append(args,
			op("eq", fld("source"), lit(k.collection)),
			op("concat", lit("books/"+route+"/"), fld("document")),
		)
	}
	return op("case", append(args, lit(nil))...)
}

// ivQuantity is a quantity at most 2 decimals (spec §3.1): core round, half
// away from zero, so a stored 1.005 is 1.01. A column's scale alone does not
// round a formula's value.
func ivQuantity(x *reports.Node) *reports.Node {
	two := 2
	return &reports.Node{Op: "round", Args: []*reports.Node{x}, Scale: &two}
}

// ivAbs is x without its sign.
func ivAbs(x *reports.Node) *reports.Node {
	return op("if", op("lt", x, lit(0)), op("sub", lit(0), x), x)
}

// ivUnitCost is a move's value ÷ its quantity, both without sign, to whole
// cents (half away from zero); blank on a revaluation (quantity 0).
func ivUnitCost() *reports.Node {
	zero := 0
	return op("if",
		op("eq", fld("quantity"), lit(0)),
		lit(nil),
		&reports.Node{Op: "div", Args: []*reports.Node{ivAbs(fld("value")), ivAbs(fld("quantity"))}, Scale: &zero},
	)
}

// ivOrderParam is the Order param: Item name by default, Item code, and the
// extra options a report adds.
func ivOrderParam(more ...reports.Option) reports.ParamDef {
	return reports.ParamDef{
		ID: "order", Type: reports.ParamChoice, Label: "Order",
		Options: append([]reports.Option{
			{Value: "name", Label: "Item name"},
			{Value: "code", Label: "Item code"},
		}, more...),
		Default: mustJSON("name"),
	}
}

// ivItemSort orders the items by the Order param (code ignoring case, an item
// with no code first; else nothing), then by name ignoring case. The move keys
// (date, then the store's order) come first: core skips them on the item
// level because they read a move, and they order an item's moves.
func ivItemSort(more ...reports.SortKey) []reports.SortKey {
	keys := []reports.SortKey{
		{Formula: fld("date")},
		{Formula: fld("seq")},
	}
	keys = append(keys, more...)
	return append(keys,
		reports.SortKey{Formula: op("if", op("eq", prm("order"), lit("code")), op("lower", ivRec("code")), lit(""))},
		reports.SortKey{Formula: op("lower", ivRec("name"))},
	)
}

// ivItemGroup is the item level, muted when the item is inactive.
func ivItemGroup() reports.Group {
	return reports.Group{
		ID: "byItem", Col: "itemKey",
		Label: inventoryItemLabel(ivRec),
		Muted: op("eq", ivRec("inactive"), lit(true)),
	}
}

// inventoryValuationSummarySpec is the moves dated on or before As of, one
// closed row for each Inventory item (spec §3.2). An item row opens to its
// moves, oldest first.
func inventoryValuationSummarySpec() *reports.Spec {
	qty := op("sum", fld("quantity"))
	value := op("sum", fld("value"))
	group := ivItemGroup()
	group.Fill = &reports.Fill{Where: op("and",
		op("eq", fld("type"), lit("inventory")),
		op("eq", fld("inactive"), lit(false)),
		op("in", fld("id"), prm("items")),
	)}
	// A filled item has no move: its sums are blank, so they read as 0.
	group.Having = op("or",
		op("ne", op("coalesce", qty, lit(0)), lit(0)),
		op("ne", op("coalesce", value, lit(0)), lit(0)),
		op("and", op("eq", prm("rows"), lit("all")), op("eq", ivRec("inactive"), lit(false))),
	)
	return &reports.Spec{
		Version: reports.CurrentVersion,
		Source:  stockMovesKey,
		Params: []reports.ParamDef{
			{ID: "asOf", Type: reports.ParamAsOf, Label: "As of", Default: mustJSON(map[string]string{"preset": "today"})},
			inventoryItemsParam(),
			{
				ID: "rows", Type: reports.ParamChoice, Label: "Rows",
				Options: []reports.Option{
					{Value: "stock", Label: "With stock"},
					{Value: "all", Label: "All items"},
				},
				Default: mustJSON("stock"),
			},
			ivOrderParam(reports.Option{Value: "value", Label: "Largest value"}),
		},
		Filter: op("and",
			op("lte", fld("date"), prm("asOf")),
			op("in", col("itemKey"), prm("items")),
		),
		Columns: inventoryValuationSummaryColumns(),
		Groups:  []reports.Group{group},
		Sort: ivItemSort(reports.SortKey{
			Formula: op("if", op("eq", prm("order"), lit("value")), value, lit(0)), Dir: "desc",
		}),
		Detail: &reports.Detail{
			Label: op("concat", fld("date"), lit(" · "), stockMoveTransaction()),
			Open:  stockMoveOpenPath(),
		},
		Display:   inventoryValuationSummaryDisplay(),
		EmptyText: "No stock on this day",
	}
}

// inventoryValuationSummaryColumns are the label, Quantity (blank on the
// Total: quantities of different items do not add up), Avg cost, Asset value
// (a drill into the Detail), % of total and the hidden item key.
//
// Avg cost is the move's unit cost on a move row; on an item row it is the
// Asset value ÷ the Quantity to whole cents, blank at a Quantity of 0 or
// below; the Total has no item, so no Avg cost.
func inventoryValuationSummaryColumns() []reports.Column {
	zero, two := 0, 2
	qty := op("sum", fld("quantity"))
	value := op("sum", fld("value"))
	return []reports.Column{
		{ID: "name", Label: "Item", Path: ivItem()},
		{ID: "quantity", Label: "Quantity", Scale: &two, BlankAbove: "byItem", Formula: ivQuantity(qty)},
		{
			ID: "avg", Label: "Avg cost",
			Formula: ivUnitCost(),
			Rollup: op("if",
				op("and", op("gt", qty, lit(0)), op("not", op("isEmpty", ivRec("id")))),
				&reports.Node{Op: "div", Args: []*reports.Node{value, qty}, Scale: &zero},
				lit(nil),
			),
		},
		{ID: "value", Label: "Asset value", Formula: value, Drill: inventoryValuationDrill()},
		{ID: "pct", Label: "% of total", Format: "percent", Detail: reports.DetailBlank,
			Formula: &reports.Node{Op: "percentOfTotal", Args: []*reports.Node{col("value")}, Scale: &two}},
		{ID: "itemKey", Label: "Item key", Hidden: true, Path: ivItem()},
	}
}

// inventoryValuationDrill opens the Detail from an item row's Asset value:
// the item, from the day of its first move on or before As of through As of,
// so the Detail's ending Asset value is the figure.
func inventoryValuationDrill() *reports.Drill {
	asOf := prm("asOf")
	firstMove := &reports.Node{
		Op:     "lookup",
		Source: stockMovesKey,
		Where: op("and",
			op("eq", link("product"), ivRec("id")),
			op("lte", fld("date"), asOf),
		),
		Value: mustJSON(fld("date")),
		Pick:  "min",
	}
	return &reports.Drill{
		Report: inventoryValuationDetailKey,
		Levels: map[string]map[string]reports.DrillValue{
			"byItem": {
				"items":  {Formula: ivRec("id")},
				"period": {Range: &reports.DrillRange{From: firstMove, To: asOf}},
			},
		},
	}
}

// inventoryValuationSummaryDisplay is the fixture's VALUATION_SUMMARY_DISPLAY:
// one line where the rows are 640 px or wider (label 200 + Quantity 88 + Avg
// cost 104 + Asset value 120 + % of total 88, with the indent and padding);
// narrower rows take two tracks: the label over both, then Quantity and Asset
// value, then Avg cost and % of total. A long label wraps to three lines, and
// no figure is cut.
func inventoryValuationSummaryDisplay() *reports.Display {
	whole := reports.ColumnFit{MinWidth: "max-content"}
	return &reports.Display{
		OneLine: &reports.DisplayOneLine{MinWidth: "640px"},
		Columns: map[string]reports.ColumnFit{
			"name":     {WhiteSpace: "normal", LineClamp: 3, MinWidth: "200px"},
			"quantity": whole,
			"avg":      whole,
			"value":    whole,
			"pct":      whole,
		},
		Layouts: []reports.DisplayLayout{{
			Width:  "mobile",
			Tracks: 2,
			Cells: []reports.DisplayCell{
				{Col: "name", Line: 1, Span: 2},
				{Col: "quantity", Line: 2},
				{Col: "value", Line: 2},
				{Col: "avg", Line: 3},
				{Col: "pct", Line: 3},
			},
		}},
	}
}

// ivOpening is the sum of a field over the section's item's moves dated
// before the period: the item's figure at the end of the day before it. With
// All dates the period has no first day, no move is before it, and it is 0.
// The lookup reads the item's moves through idx_books_stock_moves_product.
func ivOpening(field string) *reports.Node {
	return glSum(stockMovesKey, fld(field),
		op("eq", link("product"), ivRec("id")),
		op("lt", fld("date"), bound("period", "from")),
	)
}

// inventoryValuationDetailSpec is the moves of a period, one open section for
// each Inventory item with a move in the period or a quantity or value before
// it (spec §3.3). A section starts with its Beginning balance, runs On hand
// and Asset value after each move, and ends with its subtotal.
func inventoryValuationDetailSpec() *reports.Spec {
	group := ivItemGroup()
	group.Open = true
	group.Subtotals = true
	group.Fill = &reports.Fill{Where: op("and",
		op("eq", fld("type"), lit("inventory")),
		op("in", fld("id"), prm("items")),
	)}
	group.Having = op("or",
		op("gt", op("count", fld("id")), lit(0)),
		op("ne", ivOpening("quantity"), lit(0)),
		op("ne", ivOpening("value"), lit(0)),
	)
	group.Opening = &reports.Opening{
		Label: "Beginning balance",
		Cells: map[string]*reports.Node{
			"on_hand":     ivQuantity(ivOpening("quantity")),
			"asset_value": ivOpening("value"),
		},
	}
	return &reports.Spec{
		Version: reports.CurrentVersion,
		Source:  stockMovesKey,
		Params: []reports.ParamDef{
			{ID: "period", Type: reports.ParamDateRange, Label: "Period", Default: mustJSON(map[string]string{"preset": "thisMonthToDate"})},
			inventoryItemsParam(),
			ivOrderParam(),
		},
		Filter: op("and",
			op("between", fld("date"), prm("period")),
			op("in", col("itemKey"), prm("items")),
		),
		Columns:   inventoryValuationDetailColumns(),
		Groups:    []reports.Group{group},
		Sort:      ivItemSort(),
		Detail:    &reports.Detail{Label: fld("date"), Open: stockMoveOpenPath()},
		Display:   inventoryValuationDetailDisplay(),
		EmptyText: "No stock movements in this period",
	}
}

// inventoryValuationDetailColumns are the label, Transaction, Quantity,
// Unit cost, Value, On hand, Asset value, and the hidden item key.
//
// Quantity is blank when it sums to 0 (a revaluation, or moves that cancel)
// and on the Total. Unit cost is a move's own figure, so it is blank on every
// row that is not a move. On hand runs from the Beginning balance; on the
// subtotal it is the ending quantity, and the Total, which has no item, leaves
// it blank. Asset value on a move row is the stock value after the move as the
// store keeps it (value_after: the item's moves replayed by date, then seq,
// the report's own order); on the subtotal it is the ending value, and the
// Total adds the sections' ending values (total "rows"). A running sum is not
// added up by core, so Asset value reads the stored figure.
func inventoryValuationDetailColumns() []reports.Column {
	two := 2
	qty := op("sum", fld("quantity"))
	ending := op("add", ivOpening("value"), op("coalesce", op("sum", fld("value")), lit(0)))
	return []reports.Column{
		{ID: "name", Label: "Item / Date", Path: ivItem()},
		{ID: "transaction", Label: "Transaction", Formula: stockMoveTransaction()},
		{ID: "quantity", Label: "Quantity", Scale: &two, BlankAbove: "byItem", Formula: op("if",
			op("eq", qty, lit(0)), lit(nil), ivQuantity(qty),
		)},
		{ID: "unit_cost", Label: "Unit cost", Formula: ivUnitCost()},
		{ID: "value", Label: "Value", Formula: op("sum", fld("value"))},
		{
			ID: "on_hand", Label: "On hand", Scale: &two,
			Formula: ivQuantity(op("add", ivOpening("quantity"), op("runningSum", fld("quantity")))),
			Rollup: op("if",
				op("isEmpty", ivRec("id")),
				lit(nil),
				ivQuantity(op("add", ivOpening("quantity"), op("coalesce", qty, lit(0)))),
			),
		},
		{
			ID: "asset_value", Label: "Asset value",
			Formula: fld("value_after"),
			Total:   reports.TotalRows,
			Rollup:  ending,
		},
		{ID: "itemKey", Label: "Item key", Hidden: true, Path: ivItem()},
	}
}

// inventoryValuationDetailDisplay is the fixture's VALUATION_DETAIL_DISPLAY:
// one line where the rows are 860 px or wider (label 160 + Transaction 180 +
// Quantity 80 + Unit cost 96 + Value 110 + On hand 88 + Asset value 120, with
// the indent and padding). A tablet arrangement from 600 px (12 tracks): the
// label and Transaction, then the five figures. Narrower rows take six tracks:
// the label and Transaction, then Quantity, Unit cost and Value, then On hand
// and Asset value. A section, Beginning balance and subtotal row draw only the
// columns they have a value in, so an item's label takes its whole line.
func inventoryValuationDetailDisplay() *reports.Display {
	whole := reports.ColumnFit{MinWidth: "max-content"}
	return &reports.Display{
		OneLine: &reports.DisplayOneLine{MinWidth: "860px"},
		Columns: map[string]reports.ColumnFit{
			"name":        {WhiteSpace: "normal", LineClamp: 3},
			"transaction": {WhiteSpace: "normal", LineClamp: 2},
			"quantity":    whole,
			"unit_cost":   whole,
			"value":       whole,
			"on_hand":     whole,
			"asset_value": whole,
		},
		Layouts: []reports.DisplayLayout{
			{
				Width:    "tablet",
				MinWidth: "600px",
				Tracks:   12,
				Cells: []reports.DisplayCell{
					{Col: "name", Line: 1, Span: 3},
					{Col: "transaction", Line: 1, Span: 9},
					{Col: "quantity", Line: 2, Span: 2},
					{Col: "unit_cost", Line: 2, Span: 2},
					{Col: "value", Line: 2, Span: 3},
					{Col: "on_hand", Line: 2, Span: 2},
					{Col: "asset_value", Line: 2, Span: 3},
				},
			},
			{
				Width:  "mobile",
				Tracks: 6,
				Cells: []reports.DisplayCell{
					{Col: "name", Line: 1, Span: 2},
					{Col: "transaction", Line: 1, Span: 4},
					{Col: "quantity", Line: 2, Span: 2},
					{Col: "unit_cost", Line: 2, Span: 2},
					{Col: "value", Line: 2, Span: 2},
					{Col: "on_hand", Line: 3, Span: 3},
					{Col: "asset_value", Line: 3, Span: 3},
				},
			},
		},
	}
}
