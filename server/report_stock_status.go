package books

import "tinycld.org/core/reports"

// Stock Status (inventory-reports spec §3.4, §4): one flat row for each
// Inventory item and bin of books.bin_stock, with the item's On hand, On PO,
// Reorder point, Status and Preferred vendor, and a Count sheet view that
// shows the label, Bin, In bin and the write-in Counted only. Paths start at
// a bin stock row; a blank bin is No bin.

// stockStatusKey names the shipped Stock Status for good.
const stockStatusKey = "books.stock_status"

// stockStatusReport is the Stock Status Books ships. Like every Books shipped
// report it is unpublished, and Books shares it with every Books reader
// (report_shares.go). It is live: it reads the bin stock rows, the products,
// the bins and the vendors, not the journal lines.
func stockStatusReport() reports.Shipped {
	return reports.Shipped{
		Key:         stockStatusKey,
		Title:       "Stock Status",
		Description: "On hand, on purchase order and reorder point of each item, by the bin it is in. Also a count sheet.",
		Spec:        mustJSON(stockStatusSpec()),
		Revision:    1,
		Unpublished: true,
	}
}

// ssProduct reads a field of the row's item.
func ssProduct(names ...string) *reports.Node {
	return fld(append([]string{"product"}, names...)...)
}

// ssLinks is the id a chain of to-one links ends at.
func ssLinks(links ...string) reports.Path {
	p := reports.Path{}
	for _, l := range links {
		p = append(p, reports.Hop{Link: l})
	}
	return p
}

// ssIsLow is the server's low answer of the row's item (inventory-adjust
// spec §3.10), as the store keeps it.
func ssIsLow() *reports.Node { return op("eq", ssProduct("low_stock"), lit(true)) }

// ssCountSheet holds when the View param is Count sheet.
func ssCountSheet() *reports.Node { return op("eq", prm("view"), lit("count")) }

// stockStatusSpec is the bin stock rows of the Inventory items: a row with a
// quantity that is not 0, and the default bin's row of an item with nothing
// on hand (Books keeps that row at 0, keepDefaultBinRow). A blank bin and a
// blank default bin are equal: eq compiles to SQL IS.
func stockStatusSpec() *reports.Spec {
	return &reports.Spec{
		Version: reports.CurrentVersion,
		Source:  "books.bin_stock",
		Params:  stockStatusParams(),
		// An unset Bin or Vendor keeps every bin or vendor, the blank ones too.
		Filter: op("and",
			op("eq", ssProduct("type"), lit("inventory")),
			op("or",
				op("ne", fld("quantity"), lit(0)),
				op("and",
					op("eq", ssProduct("quantity_on_hand"), lit(0)),
					op("eq", &reports.Node{Path: ssLinks("bin")}, &reports.Node{Path: ssLinks("product", "default_bin")}),
				),
			),
			op("or",
				op("and", op("eq", prm("show"), lit("low")), ssIsLow()),
				op("and",
					op("ne", prm("show"), lit("low")),
					op("or",
						op("eq", ssProduct("inactive"), lit(false)),
						op("ne", ssProduct("quantity_on_hand"), lit(0)),
						op("ne", ssProduct("quantity_on_po"), lit(0)),
					),
				),
			),
			op("in", col("binKey"), prm("bins")),
			op("in", col("vendorKey"), prm("vendors")),
		),
		Columns: stockStatusColumns(),
		Sort:    stockStatusSort(),
		Detail: &reports.Detail{
			Label: inventoryItemLabel(ssProduct),
			Open:  op("concat", lit("books/products/"), ssProduct("id")),
		},
		Display:   stockStatusDisplay(),
		EmptyText: "No inventory items to show",
		// Quantities of different items do not add up.
		NoTotal: true,
	}
}

// stockStatusParams are View, Show, Bin (any number of bins, inactive ones
// included, by name in natural order; the document header names the
// picks), Vendor (the item's preferred vendor) and Order, in the order the
// chips show them.
func stockStatusParams() []reports.ParamDef {
	return []reports.ParamDef{
		{
			ID: "view", Type: reports.ParamChoice, Label: "View",
			Options: []reports.Option{
				{Value: "status", Label: "Stock status"},
				{Value: "count", Label: "Count sheet"},
			},
			Default: mustJSON("status"),
		},
		{
			ID: "show", Type: reports.ParamChoice, Label: "Show",
			Options: []reports.Option{
				{Value: "all", Label: "All items"},
				{Value: "low", Label: "Low stock only"},
			},
			Default: mustJSON("all"),
		},
		{
			ID: "bins", Type: reports.ParamChoice, Label: "Bin", Multiple: true,
			Header:      "Bin: {label}",
			OptionsFrom: &reports.OptionsFrom{Source: "books.bins", Value: path("id"), Label: path("name"), Natural: true},
		},
		vendorsParam(),
		ivOrderParam(reports.Option{Value: "bin", Label: "Bin"}),
	}
}

// stockStatusColumns are the label, Bin, In bin, On hand, On PO, Reorder
// point, Status, Preferred vendor, the write-in Counted, and the hidden bin and
// vendor keys of the filters. The Count sheet view leaves On hand, On PO,
// Reorder point, Status and Preferred vendor out of the result, and only it
// has Counted. A low item's Status and On hand are in the warning tone.
func stockStatusColumns() []reports.Column {
	two := 2
	notCount := op("ne", prm("view"), lit("count"))
	lowTone := &reports.ColumnTone{When: ssIsLow(), Tone: reports.ToneWarning}
	// The suffix keeps the mark of an inactive bin in exports and screen readers.
	// A row with no bin has a NULL value, which blankText shows as "No bin" and
	// a heading sort puts last in both directions.
	bin := op("if", op("isEmpty", &reports.Node{Path: ssLinks("bin")}), lit(nil), op("concat",
		fld("bin", "name"),
		op("if", op("eq", fld("bin", "inactive"), lit(true)), lit(" (inactive)"), lit("")),
	))
	noBin := noBinLabel
	return []reports.Column{
		{ID: "name", Label: "Item", Path: ssLinks("product")},
		{ID: "bin", Label: "Bin", Formula: bin, Natural: true, BlankText: &noBin},
		{ID: "in_bin", Label: "In bin", Scale: &two, Formula: ivQuantity(fld("quantity"))},
		{
			ID: "on_hand", Label: "On hand", Scale: &two, ShowWhen: notCount, Tone: lowTone,
			Formula: ivQuantity(ssProduct("quantity_on_hand")),
		},
		{
			ID: "on_po", Label: "On PO", Scale: &two, ShowWhen: notCount,
			Formula: blankZero(ivQuantity(ssProduct("quantity_on_po"))),
		},
		{
			ID: "reorder_point", Label: "Reorder point", Scale: &two, ShowWhen: notCount,
			Formula: blankZero(ivQuantity(ssProduct("reorder_point"))),
		},
		{
			ID: "status", Label: "Status", ShowWhen: notCount, Tone: lowTone,
			Formula: op("if", ssIsLow(), lit("Low stock"), lit(nil)),
		},
		{ID: "vendor", Label: "Preferred vendor", ShowWhen: notCount, Path: path("product", "preferred_vendor", "display_name")},
		{ID: "counted", Label: "Counted", WriteIn: true, ShowWhen: ssCountSheet()},
		{ID: "binKey", Label: "Bin key", Hidden: true, Path: ssLinks("bin")},
		{ID: "vendorKey", Label: "Vendor key", Hidden: true, Path: ssLinks("product", "preferred_vendor")},
	}
}

// stockStatusSort is the Order param (spec §3.4, Q20, Q23). "Bin": No bin
// last, the bins in natural order, then the items by name. "Item name" and
// "Item code": the items by name or code without regard to case (a blank code
// first), then by name, then the item's rows with No bin last and the bins in
// natural order. Each key is an if over the Order param, so the keys of one
// run are all of one kind.
func stockStatusSort() []reports.SortKey {
	byBin := op("eq", prm("order"), lit("bin"))
	noBinLast := op("if", op("isEmpty", &reports.Node{Path: ssLinks("bin")}), lit(1), lit(0))
	natural := op("natural", fld("bin", "name"))
	name := op("lower", ssProduct("name"))
	item := op("if", op("eq", prm("order"), lit("code")), op("lower", ssProduct("code")), name)
	return []reports.SortKey{
		{Formula: op("if", byBin, noBinLast, lit(0))},
		{Formula: op("if", byBin, natural, item)},
		{Formula: name},
		{Formula: op("if", byBin, lit(0), noBinLast)},
		{Formula: op("if", byBin, lit(""), natural)},
	}
}

// stockStatusDisplay is the fixture's STOCK_STATUS_DISPLAY
// (inventory-reports-fixture.ts, testdata/stock_status_spec.json): one line
// where the rows are 900 px or wider (label 200 + Bin 104 + In bin 72 + On
// hand 80 + On PO 72 + Reorder point 104 + Status 88 + Preferred vendor 140,
// plus padding); the label takes twice the spare room of a text column, and
// the label, Bin and Preferred vendor wrap. A tablet arrangement from 560 px
// (12 tracks) and a phone one (6 tracks); Counted has a line of its own after
// the others in each, so no line's spans pass its tracks in either view.
//
// Core shares a line by content first and by tracks only after that, so the
// label's column maxWidth and the tablet Bin and Preferred vendor cells'
// maxWidths hold the tablet's first line at its spans (6, 2, 4 of 12 tracks
// of 58 px at 700 px: label 350, Bin 117, Preferred vendor 233, each with its
// padding), also when a vendor name is long. The Bin and Preferred vendor
// caps are on the tablet cells only: core reads a cell's maxWidth in that
// arrangement alone, so one line and the phone give a long bin or vendor name
// its room. On a wide one-line row the spare room is shared by flex grow
// (label 2, Bin and Preferred vendor 1 each; Status stops at its heading's
// width, 77 px of text) until a column reaches its cap.
func stockStatusDisplay() *reports.Display {
	whole := reports.ColumnFit{MinWidth: "max-content"}
	labelGrow := 2
	return &reports.Display{
		OneLine: &reports.DisplayOneLine{MinWidth: "900px"},
		Columns: map[string]reports.ColumnFit{
			"name":          {WhiteSpace: "normal", LineClamp: 3, MinWidth: "200px", MaxWidth: "322px", FlexGrow: &labelGrow},
			"bin":           {WhiteSpace: "normal", LineClamp: 2},
			"in_bin":        whole,
			"on_hand":       whole,
			"on_po":         whole,
			"reorder_point": whole,
			"status":        {MaxWidth: "77px"},
			"vendor":        {WhiteSpace: "normal", LineClamp: 2},
			"counted":       {MinWidth: "120px"},
		},
		Layouts: []reports.DisplayLayout{
			{
				Width: "tablet", MinWidth: "560px", Tracks: 12,
				Cells: []reports.DisplayCell{
					{Col: "name", Line: 1, Span: 6},
					{Col: "bin", Line: 1, Span: 2, MaxWidth: "93px"},
					{Col: "vendor", Line: 1, Span: 4, MaxWidth: "209px"},
					{Col: "in_bin", Line: 2, Span: 2},
					{Col: "on_hand", Line: 2, Span: 2},
					{Col: "on_po", Line: 2, Span: 2},
					{Col: "reorder_point", Line: 2, Span: 3},
					{Col: "status", Line: 2, Span: 3},
					{Col: "counted", Line: 3, Span: 4},
				},
			},
			{
				Width: "mobile", Tracks: 6,
				Cells: []reports.DisplayCell{
					{Col: "name", Line: 1, Span: 6},
					{Col: "bin", Line: 2, Span: 3},
					{Col: "status", Line: 2, Span: 3},
					{Col: "in_bin", Line: 3, Span: 2},
					{Col: "on_hand", Line: 3, Span: 2},
					{Col: "on_po", Line: 3, Span: 2},
					{Col: "reorder_point", Line: 4, Span: 2},
					{Col: "vendor", Line: 4, Span: 4},
					{Col: "counted", Line: 5, Span: 3},
				},
			},
		},
	}
}
