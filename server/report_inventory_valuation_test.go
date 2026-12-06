package books

import (
	"context"
	"encoding/csv"
	"encoding/json"
	"fmt"
	"math"
	"os"
	"reflect"
	"slices"
	"strings"
	"testing"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/dbx"

	"tinycld.org/core/reports"
)

// Inventory Valuation Summary and Inventory Valuation Detail (inventory-reports
// spec §3.1 to §3.3, §3.6): the stock moves of the book, by item, as of a day
// (Summary) and in a period (Detail). Every run is the Books reader's, with a
// fixed day. The stock is written through the app (opening stock, bills, sales,
// adjustments), so every stock writer runs; a few cases write a stock move
// past the hooks (raw SQL) for a value the app never stores.
//
// The book is the small bin stock book (sbbBook.shape) plus the two rows of
// the plan's probe: a bill of 5 anchor bolts at 4.50 on 2026-11-03 and a sale
// of 2 on 2026-11-10. The anchor bolts then hold 13 units worth 54.50, and the
// five items with stock are worth 122.50.

const (
	ivSummaryKey = "books.inventory_valuation_summary"
	ivDetailKey  = "books.inventory_valuation_detail"
	ivToday      = "2026-11-27"
	// ivScaleBar is the most a run of either report may take at the scale
	// case's size (20,000 stock moves over 200 items), as the General
	// Ledger's long-run bar.
	ivScaleBar = 2 * time.Second
)

// ivBook is the small bin stock book with the Detail registered, so the
// Summary's drill into it passes core's check.
type ivBook struct {
	*sbbBook
	bill, sale *core.Record
}

func newIVBook(t *testing.T) *ivBook {
	t.Helper()
	b := newSBBEnv(t)
	reports.RegisterShipped(inventoryValuationDetailReport())
	// A drill cell needs a reports row of the Detail that the reader can view.
	mkUser(t, b.app, "owner")
	if err := reports.ReconcileShipped(b.app); err != nil {
		t.Fatalf("ReconcileShipped: %v", err)
	}
	if err := reconcileBooksReportShares(b.app); err != nil {
		t.Fatalf("reconcileBooksReportShares: %v", err)
	}
	return &ivBook{sbbBook: b}
}

// probe is shape plus the probe's bill (5 at 4.50 on 2026-11-03) and sale (2
// on 2026-11-10) of the anchor bolts.
func (b *ivBook) probe(t *testing.T) {
	t.Helper()
	b.shape(t)
	b.bill = reload(t, b.app, billsCollection, b.buy(t, b.anchor, "2026-11-03", 5, 450).Id)
	b.sale = reload(t, b.app, invoiceKind.Collection, b.sell(t, b.anchor, "2026-11-10", 2).Id)
	anchor := reload(t, b.app, "books_products", b.anchor.Id)
	if anchor.GetFloat("quantity_on_hand") != 13 || anchor.GetInt("stock_value") != 5450 {
		t.Fatalf("the anchor bolts hold %v worth %d, want 13 worth 5450",
			anchor.GetFloat("quantity_on_hand"), anchor.GetInt("stock_value"))
	}
}

// item saves an Inventory item with opening stock of qty worth value on
// 2026-07-01, in no bin.
func (b *ivBook) item(t *testing.T, name, code string, qty float64, value int64) *core.Record {
	t.Helper()
	fields := map[string]any{"type": "inventory", "name": name, "code": code, "income_account": b.revenue.Id, "cost": 500}
	if qty != 0 {
		fields["opening_quantity"], fields["opening_value"], fields["opening_date"] = qty, value, "2026-07-01"
	}
	r, err := newProduct(b.app, fields)
	if err != nil {
		t.Fatalf("save %s: %v", name, err)
	}
	return r
}

func ivRunErr(t *testing.T, app core.App, shipped reports.Shipped, reader *core.Record, params map[string]any, opts reports.Options, pageCap int) (*reports.Result, error) {
	t.Helper()
	spec, info, err := reports.Load(shipped.Spec)
	if err != nil {
		t.Fatalf("Load %s: %v", shipped.Key, err)
	}
	given := map[string]json.RawMessage{}
	for id, v := range params {
		given[id] = mustJSON(v)
	}
	if opts.Today == "" {
		opts.Today = ivToday
	}
	return reports.Run(context.Background(), app, reports.Request{
		Spec: spec, Loaded: info, Params: given, Options: opts, Auth: reader,
		Headers: readerInfo(reader).Headers, Live: shipped.Live, PageCap: pageCap,
	})
}

func (b *ivBook) summary(t *testing.T, params map[string]any, opts reports.Options) *reports.Result {
	t.Helper()
	res, err := ivRunErr(t, b.app, inventoryValuationSummaryReport(), b.users.readOnly, params, opts, 0)
	if err != nil {
		t.Fatalf("run the Summary: %v", err)
	}
	return res
}

func (b *ivBook) detail(t *testing.T, params map[string]any) *reports.Result {
	t.Helper()
	res, err := ivRunErr(t, b.app, inventoryValuationDetailReport(), b.users.readOnly, params, reports.Options{}, 0)
	if err != nil {
		t.Fatalf("run the Detail: %v", err)
	}
	return res
}

// ivPages runs the Detail with a page cap of pageCap and gives the rows of
// every page, following each page's cursor.
func (b *ivBook) detailPages(t *testing.T, params map[string]any, pageCap int) []reports.Row {
	t.Helper()
	var rows []reports.Row
	opts := reports.Options{}
	for range 100 {
		res, err := ivRunErr(t, b.app, inventoryValuationDetailReport(), b.users.readOnly, params, opts, pageCap)
		if err != nil {
			t.Fatalf("run the Detail with page cap %d: %v", pageCap, err)
		}
		rows = append(rows, res.Rows...)
		if res.Page == nil || res.Page.Next == "" {
			return rows
		}
		opts.Cursor = res.Page.Next
	}
	t.Fatalf("the Detail with page cap %d gave more than 100 pages", pageCap)
	return nil
}

var ivAllDates = map[string]any{"preset": "allDates"}

func ivGroupLabels(rows []reports.Row) []string {
	var out []string
	for _, r := range rows {
		if r.Kind == reports.KindGroup {
			out = append(out, r.Label)
		}
	}
	return out
}

func ivGroup(t *testing.T, rows []reports.Row, label string) reports.Row {
	t.Helper()
	var found []reports.Row
	for _, r := range rows {
		if r.Kind == reports.KindGroup && r.Label == label {
			found = append(found, r)
		}
	}
	if len(found) != 1 {
		t.Fatalf("%d group rows labelled %q, want one; groups %q", len(found), label, ivGroupLabels(rows))
	}
	return found[0]
}

// ivUnder are the rows of the group's section (its beginning balance, its
// moves and its subtotal), in result order.
func ivUnder(rows []reports.Row, group reports.Row) []reports.Row {
	var out []reports.Row
	for _, r := range rows {
		if r.Section == group.ID && r.ID != group.ID {
			out = append(out, r)
		}
	}
	return out
}

func ivOfKind(rows []reports.Row, kind string) []reports.Row {
	var out []reports.Row
	for _, r := range rows {
		if r.Kind == kind {
			out = append(out, r)
		}
	}
	return out
}

// ivBody are the rows other than the Total row, which core adds to every run;
// the client shows the empty text when no group or detail row is left.
func ivBody(rows []reports.Row) []reports.Row {
	var out []reports.Row
	for _, r := range rows {
		if r.Kind != reports.KindTotal {
			out = append(out, r)
		}
	}
	return out
}

func ivTotal(t *testing.T, rows []reports.Row) reports.Row {
	t.Helper()
	totals := ivOfKind(rows, reports.KindTotal)
	if len(totals) != 1 {
		t.Fatalf("%d Total rows, want one", len(totals))
	}
	return totals[0]
}

func ivLabels(rows []reports.Row) []string {
	out := make([]string, len(rows))
	for i, r := range rows {
		out[i] = r.Label
	}
	return out
}

// ivNum reads a number cell, failing on a blank one.
func ivNum(t *testing.T, r reports.Row, col string) float64 {
	t.Helper()
	v, ok := opoQty(t, r, col)
	if !ok {
		t.Errorf("%s (%s) %s is blank, want a figure", r.Label, r.Kind, col)
	}
	return v
}

func ivRequireNum(t *testing.T, r reports.Row, col string, want float64) {
	t.Helper()
	if v, ok := opoQty(t, r, col); !ok || math.Abs(v-want) > 1e-9 {
		t.Errorf("%s (%s) %s = %#v, want %v", r.Label, r.Kind, col, r.Cells[col], want)
	}
}

// ivRequireBlank fails unless the row has no figure in col (no cell, or nil).
func ivRequireBlank(t *testing.T, r reports.Row, col, why string) {
	t.Helper()
	if v, has := r.Cells[col]; has && v != nil {
		t.Errorf("%s (%s) %s = %#v, want blank (%s)", r.Label, r.Kind, col, v, why)
	}
}

func ivRequireText(t *testing.T, r reports.Row, col, want string) {
	t.Helper()
	if got, _ := r.Cells[col].(string); got != want {
		t.Errorf("%s (%s) %s = %#v, want %q", r.Label, r.Kind, col, r.Cells[col], want)
	}
}

func ivGroupProduct(t *testing.T, r reports.Row) string {
	t.Helper()
	// Core keys a group row by its group keys, then its currency keys.
	if len(r.GroupKey) < 1 {
		t.Fatalf("%s group key %v, want the item id first", r.Label, r.GroupKey)
	}
	id, ok := r.GroupKey[0].(string)
	if !ok {
		t.Fatalf("%s group key %#v, want the item id", r.Label, r.GroupKey[0])
	}
	return id
}

// ivCurrency is the currency the client draws a money cell in (core
// format.ts cellCurrency): the column's fixed currency, else the row's
// currency cell.
func ivCurrency(t *testing.T, res *reports.Result, r reports.Row, col string) string {
	t.Helper()
	c := resultColumn(t, res, col)
	if c.Currency != "" {
		return c.Currency
	}
	if c.CurrencyCell == "" {
		return ""
	}
	got, _ := r.Cells[c.CurrencyCell].(string)
	return got
}

func ivSpec(t *testing.T, shipped reports.Shipped) *reports.Spec {
	t.Helper()
	spec, _, err := reports.Load(shipped.Spec)
	if err != nil {
		t.Fatalf("Load %s: %v", shipped.Key, err)
	}
	return spec
}

// ivSpecsFile is server/testdata/inventory_valuation_specs.json, which
// tests/inventory-reports-fixture.test.ts reads too.
type ivSpecsFile struct {
	Summary ivSpecEntry `json:"summary"`
	Detail  ivSpecEntry `json:"detail"`
}

type ivSpecEntry struct {
	Key         string          `json:"key"`
	Title       string          `json:"title"`
	Description string          `json:"description"`
	EmptyText   string          `json:"emptyText"`
	Params      json.RawMessage `json:"params"`
	Columns     json.RawMessage `json:"columns"`
	Display     json.RawMessage `json:"display"`
}

func readIVSpecsFile(t *testing.T) ivSpecsFile {
	t.Helper()
	raw, err := os.ReadFile("testdata/inventory_valuation_specs.json")
	if err != nil {
		t.Fatalf("read testdata/inventory_valuation_specs.json: %v", err)
	}
	var file ivSpecsFile
	if err := json.Unmarshal(raw, &file); err != nil {
		t.Fatalf("parse testdata/inventory_valuation_specs.json: %v", err)
	}
	return file
}

// ivParamShapes is the part of each param the shared file pins: id, type,
// label, header, default and options.
func ivParamShapes(params []reports.ParamDef) json.RawMessage {
	out := make([]map[string]any, len(params))
	for i, p := range params {
		shape := map[string]any{"id": p.ID, "type": p.Type, "label": p.Label}
		if p.Header != "" {
			shape["header"] = p.Header
		}
		if len(p.Default) > 0 {
			shape["default"] = p.Default
		}
		if len(p.Options) > 0 {
			shape["options"] = p.Options
		}
		out[i] = shape
	}
	return mustJSON(out)
}

// ivColumnShapes are the id and label of each column the result shows.
func ivColumnShapes(columns []reports.Column) json.RawMessage {
	var out []map[string]string
	for _, c := range columns {
		if !c.Hidden {
			out = append(out, map[string]string{"id": c.ID, "label": c.Label})
		}
	}
	return mustJSON(out)
}

func ivShipped() []struct {
	name    string
	shipped reports.Shipped
	want    func(ivSpecsFile) ivSpecEntry
} {
	return []struct {
		name    string
		shipped reports.Shipped
		want    func(ivSpecsFile) ivSpecEntry
	}{
		{"Summary", inventoryValuationSummaryReport(), func(f ivSpecsFile) ivSpecEntry { return f.Summary }},
		{"Detail", inventoryValuationDetailReport(), func(f ivSpecsFile) ivSpecEntry { return f.Detail }},
	}
}

// Spec §3.1: each report's key, title and description (the fixture's, through
// the shared file), unpublished at revision 1; the sources pass core's check;
// each spec loads and passes Validate over books.stock_moves; every SELECT of
// one run passes EXPLAIN QUERY PLAN, and the Detail's beginning-balance lookup
// reads the item's moves through idx_books_stock_moves_product.
func TestInventoryValuationSpecsLoadValidateAndExplain(t *testing.T) {
	b := newIVBook(t)
	if err := reports.CheckSources(b.app); err != nil {
		t.Fatalf("CheckSources: %v", err)
	}
	file := readIVSpecsFile(t)
	b.probe(t)
	for _, c := range ivShipped() {
		t.Run(c.name, func(t *testing.T) {
			want := c.want(file)
			s := c.shipped
			if s.Key != want.Key {
				t.Errorf("key = %q, want %s", s.Key, want.Key)
			}
			if s.Title != want.Title {
				t.Errorf("title = %q, want %q", s.Title, want.Title)
			}
			if s.Description != want.Description {
				t.Errorf("description = %q, want %q", s.Description, want.Description)
			}
			if !s.Unpublished || s.Revision != 1 {
				t.Errorf("unpublished %v revision %d, want an unpublished shipped report at revision 1", s.Unpublished, s.Revision)
			}
			spec := ivSpec(t, s)
			if spec.Source != stockMovesKey {
				t.Errorf("source = %q, want %s", spec.Source, stockMovesKey)
			}
			if err := reports.Validate(b.app, spec); err != nil {
				t.Fatalf("Validate: %v", err)
			}

			var res *reports.Result
			var runErr error
			var statements []string
			seen := map[string]bool{}
			recordStatements(t, b.app, func(statement string) {
				st := strings.TrimSpace(statement)
				upper := strings.ToUpper(st)
				if (strings.HasPrefix(upper, "SELECT") || strings.HasPrefix(upper, "WITH")) && !seen[st] {
					seen[st] = true
					statements = append(statements, st)
				}
			}, func() {
				res, runErr = ivRunErr(t, b.app, s, b.users.readOnly, nil, reports.Options{}, 0)
			})
			if runErr != nil {
				t.Fatalf("Run: %v", runErr)
			}
			if len(ivGroupLabels(res.Rows)) == 0 {
				t.Fatalf("the run has no item rows; rows %q", ivLabels(res.Rows))
			}
			if len(statements) == 0 {
				t.Fatal("the run recorded no SELECT statement")
			}
			// explainStatements fails the test on a statement EXPLAIN QUERY PLAN refuses.
			steps := explainStatements(t, b.app, statements)
			if len(steps) == 0 {
				t.Fatalf("EXPLAIN QUERY PLAN gave no step for %d statements", len(statements))
			}
			if c.name != "Detail" {
				return
			}
			if !slices.ContainsFunc(steps, func(s planStep) bool {
				return strings.Contains(s.Detail, "idx_books_stock_moves_product")
			}) {
				t.Errorf("no step reads idx_books_stock_moves_product; the beginning-balance lookups scan the moves:\n%s", arPlanText(steps))
			}
		})
	}
}

// The Go shipped reports and tests/inventory-reports-fixture.test.ts hold the
// same empty texts, params (ids, labels, defaults, options), column ids and
// labels, and display, through the one specs file. The defaults are spec §3.2
// and §3.3's: As of today, Rows "stock", Order "name"; Period this month to
// date.
func TestInventoryValuationMatchesSharedSpecsFile(t *testing.T) {
	file := readIVSpecsFile(t)
	for _, c := range ivShipped() {
		t.Run(c.name, func(t *testing.T) {
			want := c.want(file)
			spec := ivSpec(t, c.shipped)
			if spec.EmptyText != want.EmptyText {
				t.Errorf("emptyText = %q, want %q", spec.EmptyText, want.EmptyText)
			}
			if got := ivParamShapes(spec.Params); !jsonEqual(t, got, string(want.Params)) {
				t.Errorf("params =\n%s\nwant testdata/inventory_valuation_specs.json params\n%s", got, want.Params)
			}
			if got := ivColumnShapes(spec.Columns); !jsonEqual(t, got, string(want.Columns)) {
				t.Errorf("columns =\n%s\nwant testdata/inventory_valuation_specs.json columns\n%s", got, want.Columns)
			}
			if got := mustJSON(spec.Display); !jsonEqual(t, got, string(want.Display)) {
				t.Errorf("display =\n%s\nwant testdata/inventory_valuation_specs.json display\n%s", got, want.Display)
			}
		})
	}
}

// Spec §3.2, §3.3: a run with no params resolves As of to today, Rows to
// "stock" and Order to "name" (Summary), and Period to this month to date
// (Detail).
func TestInventoryValuationParamDefaults(t *testing.T) {
	b := newIVBook(t)
	b.probe(t)
	resolved := func(res *reports.Result, id string) reports.ResolvedParam {
		t.Helper()
		for _, p := range res.Params {
			if p.ID == id {
				return p
			}
		}
		t.Fatalf("the run resolved no param %s; params %+v", id, res.Params)
		return reports.ResolvedParam{}
	}
	sum := b.summary(t, nil, reports.Options{})
	if got := resolved(sum, "asOf").Value; got != ivToday {
		t.Errorf("As of = %#v, want today %s", got, ivToday)
	}
	if got := resolved(sum, "rows").Value; got != "stock" {
		t.Errorf("Rows = %#v, want stock", got)
	}
	if got := resolved(sum, "order").Value; got != "name" {
		t.Errorf("Summary Order = %#v, want name", got)
	}
	if got := resolved(sum, "items"); !got.Unset {
		t.Errorf("Summary Item = %+v, want unset (every item)", got)
	}
	det := b.detail(t, nil)
	if got := resolved(det, "period"); got.From != "2026-11-01" || got.To != ivToday {
		t.Errorf("Period = %s to %s, want this month to date, 2026-11-01 to %s", got.From, got.To, ivToday)
	}
	if got := resolved(det, "order").Value; got != "name" {
		t.Errorf("Detail Order = %#v, want name", got)
	}
}

// Spec §3.2: as of today each item's Quantity and Asset value are the item's
// quantity on hand and stock value; one row for each Inventory item with
// stock, closed at the start, in name order.
func TestInventoryValuationSummaryAsOfTodayMatchesTheItems(t *testing.T) {
	b := newIVBook(t)
	b.probe(t)
	res := b.summary(t, nil, reports.Options{})
	want := []string{"ZZ-ANCHOR · Anchor bolts", "BUB-1 · Bubble wrap", "AA-CABLE · Cable ties", "CLAMP-1 · Clamps", "DRILL-1 · Drill bits (inactive)"}
	if got := ivGroupLabels(res.Rows); !reflect.DeepEqual(got, want) {
		t.Fatalf("item rows %q, want %q", got, want)
	}
	for _, r := range ivOfKind(res.Rows, reports.KindGroup) {
		product := reload(t, b.app, "books_products", ivGroupProduct(t, r))
		ivRequireNum(t, r, "quantity", product.GetFloat("quantity_on_hand"))
		ivRequireNum(t, r, "value", float64(product.GetInt("stock_value")))
		if r.Expanded {
			t.Errorf("%s is open at the start, want closed", r.Label)
		}
	}
	if got := ivOfKind(res.Rows, reports.KindDetail); len(got) != 0 {
		t.Errorf("move rows %q with no item opened, want none", ivLabels(got))
	}
}

// Spec §3.2: the figures are the sums of the moves dated on or before As of. A
// bill dated before an earlier As of day changes that day's figures; one
// dated after it does not.
func TestInventoryValuationSummaryAsOfAnEarlierDay(t *testing.T) {
	b := newIVBook(t)
	anchor := b.sbbItem(t, "Anchor bolts", "ZZ-ANCHOR", b.aisle.Id, 10, 0)
	const label, day = "ZZ-ANCHOR · Anchor bolts", "2026-09-01"
	at := func(asOf string) reports.Row {
		t.Helper()
		return ivGroup(t, b.summary(t, map[string]any{"asOf": asOf}, reports.Options{}).Rows, label)
	}
	before := at(day)
	ivRequireNum(t, before, "quantity", 10)
	ivRequireNum(t, before, "value", 4000)

	b.buy(t, anchor, "2026-08-10", 5, 450)
	earlier := at(day)
	ivRequireNum(t, earlier, "quantity", 15)
	ivRequireNum(t, earlier, "value", 6250)

	b.buy(t, anchor, "2026-10-05", 3, 500)
	later := at(day)
	ivRequireNum(t, later, "quantity", 15)
	ivRequireNum(t, later, "value", 6250)
	today := at(ivToday)
	ivRequireNum(t, today, "quantity", 18)
	ivRequireNum(t, today, "value", 7750)
}

// Spec §3.2: Avg cost is Asset value ÷ Quantity to whole cents (13 units worth
// 54.50 give 4.19), blank at a quantity of 0 or below and on the Total; an
// oversold item shows its negative quantity and the engine's value (minus the
// last known cost); the Total holds the sum of Asset value and 100.00%, and
// no Quantity; % of total has 2 places.
func TestInventoryValuationSummaryAvgCostAndTotal(t *testing.T) {
	b := newIVBook(t)
	b.probe(t)
	zero := b.sbbItem(t, "Zero widgets", "ZERO-1", "", 2, 0)
	b.sell(t, zero, "2026-11-12", 2)
	over := b.sbbItem(t, "Oversold gizmos", "OVER-1", "", 2, 0)
	b.sell(t, over, "2026-11-13", 3)

	res := b.summary(t, map[string]any{"rows": "all"}, reports.Options{})
	anchor := ivGroup(t, res.Rows, "ZZ-ANCHOR · Anchor bolts")
	ivRequireNum(t, anchor, "quantity", 13)
	ivRequireNum(t, anchor, "value", 5450)
	ivRequireNum(t, anchor, "avg", 419)

	zeroRow := ivGroup(t, res.Rows, "ZERO-1 · Zero widgets")
	ivRequireNum(t, zeroRow, "quantity", 0)
	ivRequireBlank(t, zeroRow, "avg", "Quantity is 0")

	overRow := ivGroup(t, res.Rows, "OVER-1 · Oversold gizmos")
	ivRequireNum(t, overRow, "quantity", -1)
	ivRequireNum(t, overRow, "value", -400)
	ivRequireBlank(t, overRow, "avg", "Quantity is below 0")

	total := ivTotal(t, res.Rows)
	var sum float64
	for _, r := range ivOfKind(res.Rows, reports.KindGroup) {
		sum += ivNum(t, r, "value")
	}
	if sum != 12250-400 {
		t.Errorf("the item rows add to %v, want 11850 (122.50 less the oversold 4.00)", sum)
	}
	ivRequireNum(t, total, "value", sum)
	ivRequireNum(t, total, "pct", 100)
	ivRequireBlank(t, total, "quantity", "quantities of different items do not add up")
	ivRequireBlank(t, total, "avg", "the Total has no Avg cost")
	// 54.50 of 118.50 is 45.99%.
	ivRequireNum(t, anchor, "pct", 45.99)
}

// Spec §3.2: Rows "With stock" lists an item whose Quantity or Asset value is
// not 0; "All items" adds each active Inventory item with neither (one with no
// move at all too) and no inactive one. An inactive item with stock shows
// under both, muted, its label ending in " (inactive)".
func TestInventoryValuationSummaryRows(t *testing.T) {
	b := newIVBook(t)
	b.probe(t)
	zero := b.sbbItem(t, "Zero widgets", "ZERO-1", "", 2, 0)
	b.sell(t, zero, "2026-11-12", 2)
	b.item(t, "Label printer", "PRN-1", 0, 0)

	stock := ivGroupLabels(b.summary(t, map[string]any{"rows": "stock"}, reports.Options{}).Rows)
	all := b.summary(t, map[string]any{"rows": "all"}, reports.Options{})
	allLabels := ivGroupLabels(all.Rows)
	for _, label := range []string{"ZERO-1 · Zero widgets", "PRN-1 · Label printer"} {
		if slices.Contains(stock, label) {
			t.Errorf("Rows With stock lists %q, an item at 0 and 0", label)
		}
		if !slices.Contains(allLabels, label) {
			t.Errorf("Rows All items does not list the active %q; rows %q", label, allLabels)
		}
	}
	for _, labels := range [][]string{stock, allLabels} {
		for _, label := range labels {
			if strings.Contains(label, "Epoxy") {
				t.Errorf("row %q: an inactive item at 0 and 0 is listed", label)
			}
		}
	}
	if !slices.Contains(stock, "DRILL-1 · Drill bits (inactive)") {
		t.Errorf("Rows With stock does not list the inactive item with stock; rows %q", stock)
	}
	drill := ivGroup(t, all.Rows, "DRILL-1 · Drill bits (inactive)")
	if !drill.Muted {
		t.Errorf("the inactive item's row is not muted")
	}
	if anchor := ivGroup(t, all.Rows, "ZZ-ANCHOR · Anchor bolts"); anchor.Muted {
		t.Errorf("the active anchor bolts' row is muted")
	}
}

// Spec §3.2: the Item pick keeps the picked items; Order "Item name" (the
// default), "Item code" and "Largest value" (largest first).
func TestInventoryValuationSummaryItemsAndOrder(t *testing.T) {
	b := newIVBook(t)
	b.probe(t)
	picked := b.summary(t, map[string]any{"items": []string{b.cable.Id, b.anchor.Id}}, reports.Options{})
	if got, want := ivGroupLabels(picked.Rows), []string{"ZZ-ANCHOR · Anchor bolts", "AA-CABLE · Cable ties"}; !reflect.DeepEqual(got, want) {
		t.Errorf("Item = anchor bolts and cable ties: rows %q, want %q", got, want)
	}
	for _, c := range []struct {
		order string
		want  []string
	}{
		{"name", []string{"ZZ-ANCHOR · Anchor bolts", "BUB-1 · Bubble wrap", "AA-CABLE · Cable ties", "CLAMP-1 · Clamps", "DRILL-1 · Drill bits (inactive)"}},
		{"code", []string{"AA-CABLE · Cable ties", "BUB-1 · Bubble wrap", "CLAMP-1 · Clamps", "DRILL-1 · Drill bits (inactive)", "ZZ-ANCHOR · Anchor bolts"}},
		// 54.50, 28.00, 20.00, 12.00, 8.00.
		{"value", []string{"ZZ-ANCHOR · Anchor bolts", "AA-CABLE · Cable ties", "BUB-1 · Bubble wrap", "CLAMP-1 · Clamps", "DRILL-1 · Drill bits (inactive)"}},
	} {
		got := ivGroupLabels(b.summary(t, map[string]any{"order": c.order}, reports.Options{}).Rows)
		if !reflect.DeepEqual(got, c.want) {
			t.Errorf("Order %s: rows %q, want %q", c.order, got, c.want)
		}
	}
}

// Spec §3.2, §3.6: an opened item row shows its moves on or before As of,
// oldest first, labelled "<date> · <transaction>", with the move's signed
// Quantity and Asset value and its unit cost as Avg cost (positive on a
// sale); each move row opens its document.
func TestInventoryValuationSummaryOpensAnItemToItsMoves(t *testing.T) {
	b := newIVBook(t)
	b.probe(t)
	opening := openingOf(t, b.app, b.anchor)
	if opening == nil {
		t.Fatal("the anchor bolts have no opening adjustment")
	}
	// Open the item row by the key core gave it in a first run.
	first := ivGroup(t, b.summary(t, nil, reports.Options{}).Rows, "ZZ-ANCHOR · Anchor bolts")
	if ivGroupProduct(t, first) != b.anchor.Id {
		t.Fatalf("the anchor bolts' row key %v does not start with the item id", first.GroupKey)
	}
	key := first.GroupKey
	res := b.summary(t, nil, reports.Options{Expand: [][]any{key}})
	group := ivGroup(t, res.Rows, "ZZ-ANCHOR · Anchor bolts")
	if !group.Expanded {
		t.Errorf("the opened item row is not open")
	}
	moves := ivOfKind(ivUnder(res.Rows, group), reports.KindDetail)
	bill, sale := "Bill "+b.bill.GetString("number"), "Invoice "+b.sale.GetString("number")
	if got, want := ivLabels(moves), []string{"2026-07-01 · Opening stock", "2026-11-03 · " + bill, "2026-11-10 · " + sale}; !reflect.DeepEqual(got, want) {
		t.Fatalf("move rows %q, want %q", got, want)
	}
	opens := []string{
		"books/inventory-adjustments/" + opening.Id,
		"books/bills/" + b.bill.Id,
		"books/invoices/" + b.sale.Id,
	}
	for i, r := range moves {
		if r.Open != opens[i] {
			t.Errorf("%s opens %q, want %q", r.Label, r.Open, opens[i])
		}
	}
	ivRequireNum(t, moves[0], "quantity", 10)
	ivRequireNum(t, moves[0], "value", 4000)
	ivRequireNum(t, moves[0], "avg", 400)
	ivRequireNum(t, moves[1], "quantity", 5)
	ivRequireNum(t, moves[1], "value", 2250)
	ivRequireNum(t, moves[1], "avg", 450)
	ivRequireNum(t, moves[2], "quantity", -2)
	ivRequireNum(t, moves[2], "value", -800)
	ivRequireNum(t, moves[2], "avg", 400)

	// As of the day before the sale, the opened row stops at the bill.
	early := b.summary(t, map[string]any{"asOf": "2026-11-09"}, reports.Options{Expand: [][]any{key}})
	earlyMoves := ivOfKind(ivUnder(early.Rows, ivGroup(t, early.Rows, "ZZ-ANCHOR · Anchor bolts")), reports.KindDetail)
	if got, want := ivLabels(earlyMoves), []string{"2026-07-01 · Opening stock", "2026-11-03 · " + bill}; !reflect.DeepEqual(got, want) {
		t.Errorf("As of 2026-11-09: move rows %q, want %q", got, want)
	}
}

// Spec §3.2: the Asset value of an item row drills into the Detail for that
// item, from the day of its first move through As of.
func TestInventoryValuationSummaryDrillsIntoTheDetail(t *testing.T) {
	b := newIVBook(t)
	b.probe(t)
	spec := ivSpec(t, inventoryValuationSummaryReport())
	var value *reports.Column
	for i := range spec.Columns {
		if spec.Columns[i].ID == "value" {
			value = &spec.Columns[i]
		}
	}
	if value == nil || value.Drill == nil || value.Drill.Report != ivDetailKey {
		t.Fatalf("the value column's drill = %+v, want one into %s", value, ivDetailKey)
	}
	for _, asOf := range []string{ivToday, "2026-11-05"} {
		res := b.summary(t, map[string]any{"asOf": asOf}, reports.Options{})
		requireDrill(t, ivGroup(t, res.Rows, "ZZ-ANCHOR · Anchor bolts"), "value", map[string]string{
			"items": idList(b.anchor.Id), "period": rangeJSON("2026-07-01", asOf),
		})
	}
}

// Spec §3.2, §3.3: a book with no stock gives no row, and each report's empty
// text is the fixture's.
func TestInventoryValuationEmpty(t *testing.T) {
	b := newIVBook(t)
	file := readIVSpecsFile(t)
	if res := b.summary(t, nil, reports.Options{}); len(ivBody(res.Rows)) != 0 {
		t.Errorf("an empty book: Summary rows %q, want the Total row only", ivLabels(res.Rows))
	}
	if res := b.detail(t, nil); len(ivBody(res.Rows)) != 0 {
		t.Errorf("an empty book: Detail rows %q, want the Total row only", ivLabels(res.Rows))
	}
	if got := ivSpec(t, inventoryValuationSummaryReport()).EmptyText; got != file.Summary.EmptyText || got != "No stock on this day" {
		t.Errorf("Summary emptyText = %q, want %q", got, file.Summary.EmptyText)
	}
	if got := ivSpec(t, inventoryValuationDetailReport()).EmptyText; got != file.Detail.EmptyText || got != "No stock movements in this period" {
		t.Errorf("Detail emptyText = %q, want %q", got, file.Detail.EmptyText)
	}
}

// Spec §3.3: a section for an item with a move in the period and for one
// with only a beginning quantity, none for an item with neither; the
// Beginning balance is the item's On hand and Asset value before the period
// (10 and 40.00 for the anchor bolts before November), 0 and 0 with All
// dates; each section is open at the start.
func TestInventoryValuationDetailSectionsAndBeginningBalance(t *testing.T) {
	b := newIVBook(t)
	b.probe(t)
	b.item(t, "Label printer", "PRN-1", 0, 0)
	res := b.detail(t, nil)
	want := []string{"ZZ-ANCHOR · Anchor bolts", "BUB-1 · Bubble wrap", "AA-CABLE · Cable ties", "CLAMP-1 · Clamps", "DRILL-1 · Drill bits (inactive)"}
	if got := ivGroupLabels(res.Rows); !reflect.DeepEqual(got, want) {
		t.Fatalf("sections %q, want %q (no section for the epoxy or the printer)", got, want)
	}
	for _, g := range ivOfKind(res.Rows, reports.KindGroup) {
		if !g.Expanded {
			t.Errorf("section %s is closed at the start, want open", g.Label)
		}
		if g.Open != "" {
			t.Errorf("section %s opens %q, want no link of its own", g.Label, g.Open)
		}
	}

	anchor := ivUnder(res.Rows, ivGroup(t, res.Rows, "ZZ-ANCHOR · Anchor bolts"))
	if len(anchor) == 0 || anchor[0].Kind != reports.KindOpening || anchor[0].Label != "Beginning balance" {
		t.Fatalf("the anchor bolts' section starts %q, want the Beginning balance row", ivLabels(anchor))
	}
	ivRequireNum(t, anchor[0], "on_hand", 10)
	ivRequireNum(t, anchor[0], "asset_value", 4000)
	ivRequireBlank(t, anchor[0], "unit_cost", "not a move")
	ivRequireBlank(t, anchor[0], "quantity", "not a move")

	// The cable ties have no move in November: the Beginning balance and the
	// subtotal only.
	cable := ivUnder(res.Rows, ivGroup(t, res.Rows, "AA-CABLE · Cable ties"))
	if got := []string{}; len(cable) != 2 || cable[0].Kind != reports.KindOpening || cable[1].Kind != reports.KindSubtotal {
		for _, r := range cable {
			got = append(got, r.Kind+" "+r.Label)
		}
		t.Fatalf("the cable ties' section = %q, want the Beginning balance and the subtotal", got)
	}
	ivRequireNum(t, cable[0], "on_hand", 7)
	ivRequireNum(t, cable[0], "asset_value", 2800)
	ivRequireNum(t, cable[1], "on_hand", 7)
	ivRequireNum(t, cable[1], "asset_value", 2800)

	all := b.detail(t, map[string]any{"period": ivAllDates})
	opening := ivUnder(all.Rows, ivGroup(t, all.Rows, "ZZ-ANCHOR · Anchor bolts"))
	if len(opening) < 2 || opening[0].Kind != reports.KindOpening {
		t.Fatalf("All dates: the anchor bolts' section = %q, want the Beginning balance first", ivLabels(opening))
	}
	ivRequireNum(t, opening[0], "on_hand", 0)
	ivRequireNum(t, opening[0], "asset_value", 0)
	ivRequireText(t, opening[1], "transaction", "Opening stock")
}

// Spec §3.3: the move rows of the period with the move's date, Transaction,
// signed Quantity, Unit cost (4.50 for a receipt of 5 worth 22.50), Value, and
// On hand and Asset value after the move; the subtotal "Total <label>" with
// the period's Quantity and Value and the ending On hand and Asset value.
func TestInventoryValuationDetailMoveRows(t *testing.T) {
	b := newIVBook(t)
	b.probe(t)
	res := b.detail(t, nil)
	rows := ivUnder(res.Rows, ivGroup(t, res.Rows, "ZZ-ANCHOR · Anchor bolts"))
	kinds := make([]string, len(rows))
	for i, r := range rows {
		kinds[i] = r.Kind
	}
	if want := []string{reports.KindOpening, reports.KindDetail, reports.KindDetail, reports.KindSubtotal}; !reflect.DeepEqual(kinds, want) {
		t.Fatalf("the anchor bolts' section kinds %q (%q), want %q", kinds, ivLabels(rows), want)
	}
	bill, sale, subtotal := rows[1], rows[2], rows[3]

	if bill.Label != "2026-11-03" {
		t.Errorf("the bill's row is labelled %q, want its date 2026-11-03", bill.Label)
	}
	ivRequireText(t, bill, "transaction", "Bill "+b.bill.GetString("number"))
	ivRequireNum(t, bill, "quantity", 5)
	ivRequireNum(t, bill, "unit_cost", 450)
	ivRequireNum(t, bill, "value", 2250)
	ivRequireNum(t, bill, "on_hand", 15)
	ivRequireNum(t, bill, "asset_value", 6250)
	if bill.Open != "books/bills/"+b.bill.Id {
		t.Errorf("the bill's row opens %q, want books/bills/%s", bill.Open, b.bill.Id)
	}

	if sale.Label != "2026-11-10" {
		t.Errorf("the sale's row is labelled %q, want its date 2026-11-10", sale.Label)
	}
	ivRequireText(t, sale, "transaction", "Invoice "+b.sale.GetString("number"))
	ivRequireNum(t, sale, "quantity", -2)
	ivRequireNum(t, sale, "unit_cost", 400)
	ivRequireNum(t, sale, "value", -800)
	ivRequireNum(t, sale, "on_hand", 13)
	ivRequireNum(t, sale, "asset_value", 5450)
	if sale.Open != "books/invoices/"+b.sale.Id {
		t.Errorf("the sale's row opens %q, want books/invoices/%s", sale.Open, b.sale.Id)
	}

	if subtotal.Label != "Total ZZ-ANCHOR · Anchor bolts" {
		t.Errorf("the subtotal is labelled %q, want \"Total ZZ-ANCHOR · Anchor bolts\"", subtotal.Label)
	}
	ivRequireNum(t, subtotal, "quantity", 3)
	ivRequireNum(t, subtotal, "value", 1450)
	ivRequireNum(t, subtotal, "on_hand", 13)
	ivRequireNum(t, subtotal, "asset_value", 5450)
	ivRequireBlank(t, subtotal, "unit_cost", "not a move")
}

// Spec §3.3: move rows by date, then by the store's order (seq): a move made
// later with an earlier date comes first, and two moves of one day keep the
// order they were made in. A subtotal whose moves add to a quantity of 0 (+2
// and -2) has a blank Quantity.
func TestInventoryValuationDetailMoveOrderAndZeroQuantity(t *testing.T) {
	b := newIVBook(t)
	gadget := b.sbbItem(t, "Gadget", "GAD-1", "", 4, 0)
	sold := reload(t, b.app, invoiceKind.Collection, b.sell(t, gadget, "2026-11-14", 2).Id)
	sameDay := reload(t, b.app, billsCollection, b.buy(t, gadget, "2026-11-14", 2, 450).Id)
	earlier := reload(t, b.app, billsCollection, b.buy(t, gadget, "2026-11-06", 1, 450).Id)
	pair := b.sbbItem(t, "Pair", "PAIR-1", "", 4, 0)
	b.buy(t, pair, "2026-11-15", 2, 400)
	b.sell(t, pair, "2026-11-16", 2)

	res := b.detail(t, nil)
	moves := ivOfKind(ivUnder(res.Rows, ivGroup(t, res.Rows, "GAD-1 · Gadget")), reports.KindDetail)
	var got []string
	for _, r := range moves {
		text, _ := r.Cells["transaction"].(string)
		got = append(got, r.Label+" "+text)
	}
	want := []string{
		"2026-11-06 Bill " + earlier.GetString("number"),
		"2026-11-14 Invoice " + sold.GetString("number"),
		"2026-11-14 Bill " + sameDay.GetString("number"),
	}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("the gadget's moves %q, want %q (by date, then seq)", got, want)
	}

	pairRows := ivOfKind(ivUnder(res.Rows, ivGroup(t, res.Rows, "PAIR-1 · Pair")), reports.KindSubtotal)
	if len(pairRows) != 1 {
		t.Fatalf("%d subtotals of the pair, want one", len(pairRows))
	}
	ivRequireBlank(t, pairRows[0], "quantity", "the moves add to 0")
	ivRequireNum(t, pairRows[0], "on_hand", 4)
}

// Spec §3.3: On hand and Asset value on each move row are the item's figures
// after the move, in the report's order (date, then seq): the Beginning
// balance plus the running sum of Quantity and of Value. Two moves share one
// day, and a receipt dated before them is made after them, so the stored
// value after each later move must follow the back-dated receipt.
func TestInventoryValuationDetailRunningFiguresAfterABackDatedReceipt(t *testing.T) {
	b := newIVBook(t)
	gadget := b.sbbItem(t, "Gadget", "GAD-1", "", 4, 0)
	sameDayBuy := reload(t, b.app, billsCollection, b.buy(t, gadget, "2026-11-14", 2, 450).Id)
	sameDaySale := reload(t, b.app, invoiceKind.Collection, b.sell(t, gadget, "2026-11-14", 3).Id)
	backDated := reload(t, b.app, billsCollection, b.buy(t, gadget, "2026-11-06", 3, 520).Id)

	res := b.detail(t, nil)
	rows := ivUnder(res.Rows, ivGroup(t, res.Rows, "GAD-1 · Gadget"))
	if len(rows) != 5 || rows[0].Kind != reports.KindOpening || rows[4].Kind != reports.KindSubtotal {
		t.Fatalf("the gadget's section %q, want the Beginning balance, three moves and the subtotal", ivLabels(rows))
	}
	opening := rows[0]
	ivRequireNum(t, opening, "on_hand", 4)
	ivRequireNum(t, opening, "asset_value", 1600)

	moves := rows[1:4]
	var order []string
	for _, r := range moves {
		text, _ := r.Cells["transaction"].(string)
		order = append(order, r.Label+" "+text)
	}
	wantOrder := []string{
		"2026-11-06 Bill " + backDated.GetString("number"),
		"2026-11-14 Bill " + sameDayBuy.GetString("number"),
		"2026-11-14 Invoice " + sameDaySale.GetString("number"),
	}
	if !reflect.DeepEqual(order, wantOrder) {
		t.Fatalf("the gadget's moves %q, want %q (by date, then seq)", order, wantOrder)
	}

	onHand, value := ivNum(t, opening, "on_hand"), ivNum(t, opening, "asset_value")
	for _, r := range moves {
		onHand += ivNum(t, r, "quantity")
		value += ivNum(t, r, "value")
		ivRequireNum(t, r, "on_hand", onHand)
		ivRequireNum(t, r, "asset_value", value)
	}
	// 4 + 3 + 2 - 3 on hand at the end.
	if onHand != 6 {
		t.Errorf("the gadget ends with %v on hand, want 6", onHand)
	}
	subtotal := rows[4]
	ivRequireNum(t, subtotal, "on_hand", onHand)
	ivRequireNum(t, subtotal, "asset_value", value)
	product := reload(t, b.app, "books_products", gadget.Id)
	if float64(product.GetInt("stock_value")) != value {
		t.Errorf("the gadget's stock value is %d, the Detail ends at %v", product.GetInt("stock_value"), value)
	}
}

// Spec §3.3: Transaction is "Opening stock" for an opening move, the kind's
// word and the document's number otherwise ("Inventory adjustment <n>"), the
// word alone when the document has no number; a revaluation has a blank
// Quantity and Unit cost and opens its adjustment.
func TestInventoryValuationDetailTransactionTexts(t *testing.T) {
	b := newIVBook(t)
	labels := b.sbbItem(t, "Labels", "LBL-1", "", 6, 0)
	revalue := postAdjustmentOf(t, b.binStockEnv, "2026-11-10", "", adjustmentLineInput{Product: labels.Id, Value: -120})
	cable := b.sbbItem(t, "Cable ties", "AA-CABLE", "", 7, 0)
	unnumbered := b.buy(t, cable, "2026-11-05", 1, 400)
	if _, err := b.app.DB().NewQuery("UPDATE books_stock_moves SET document_number = '' WHERE source = {:s} AND document = {:d}").
		Bind(dbx.Params{"s": billsCollection, "d": unnumbered.Id}).Execute(); err != nil {
		t.Fatalf("blank the bill's number on its move: %v", err)
	}

	res := b.detail(t, map[string]any{"period": ivAllDates})
	labelRows := ivOfKind(ivUnder(res.Rows, ivGroup(t, res.Rows, "LBL-1 · Labels")), reports.KindDetail)
	if len(labelRows) != 2 {
		t.Fatalf("the labels' moves %q, want the opening and the revaluation", ivLabels(labelRows))
	}
	ivRequireText(t, labelRows[0], "transaction", "Opening stock")
	if opening := openingOf(t, b.app, labels); opening == nil || labelRows[0].Open != "books/inventory-adjustments/"+opening.Id {
		t.Errorf("the opening move opens %q, want its opening adjustment", labelRows[0].Open)
	}
	reval := labelRows[1]
	ivRequireText(t, reval, "transaction", "Inventory adjustment "+revalue.GetString("number"))
	ivRequireBlank(t, reval, "quantity", "a revaluation")
	ivRequireBlank(t, reval, "unit_cost", "a revaluation")
	ivRequireNum(t, reval, "value", -120)
	ivRequireNum(t, reval, "on_hand", 6)
	ivRequireNum(t, reval, "asset_value", 2400-120)
	if reval.Open != "books/inventory-adjustments/"+revalue.Id {
		t.Errorf("the revaluation opens %q, want books/inventory-adjustments/%s", reval.Open, revalue.Id)
	}

	cableRows := ivOfKind(ivUnder(res.Rows, ivGroup(t, res.Rows, "AA-CABLE · Cable ties")), reports.KindDetail)
	if len(cableRows) != 2 {
		t.Fatalf("the cable ties' moves %q, want the opening and the bill", ivLabels(cableRows))
	}
	ivRequireText(t, cableRows[1], "transaction", "Bill")
}

// Spec §3.3: Unit cost is value ÷ quantity, both without sign, to whole cents,
// half away from zero: 3 units worth 0.10 give 0.03, 2 units worth 0.05 give
// 0.03.
func TestInventoryValuationDetailUnitCostRounds(t *testing.T) {
	b := newIVBook(t)
	thirds := b.item(t, "Thirds", "TH-1", 3, 10)
	halves := b.item(t, "Halves", "HA-1", 2, 5)
	res := b.detail(t, map[string]any{"period": ivAllDates, "items": []string{thirds.Id, halves.Id}})
	for _, label := range []string{"TH-1 · Thirds", "HA-1 · Halves"} {
		moves := ivOfKind(ivUnder(res.Rows, ivGroup(t, res.Rows, label)), reports.KindDetail)
		if len(moves) != 1 {
			t.Fatalf("%s moves %q, want the opening move", label, ivLabels(moves))
		}
		ivRequireNum(t, moves[0], "unit_cost", 3)
	}
}

// Spec §3.3: the Total holds the period's Value and the sum of the sections'
// ending Asset values, equal to the Summary's Total as of the period's last
// day, and no Quantity, Unit cost or On hand; its Asset value is money (a
// currency); a paged run (page cap 3) gives the same Total; each section's
// ending Asset value is the Summary's Asset value of the item on that day.
func TestInventoryValuationDetailTotalMatchesTheSummary(t *testing.T) {
	b := newIVBook(t)
	b.probe(t)
	res := b.detail(t, nil)
	total := ivTotal(t, res.Rows)
	ivRequireNum(t, total, "value", 2250-800)
	var ending float64
	for _, s := range ivOfKind(res.Rows, reports.KindSubtotal) {
		ending += ivNum(t, s, "asset_value")
	}
	if ending != 12250 {
		t.Errorf("the sections end at %v, want 12250", ending)
	}
	ivRequireNum(t, total, "asset_value", ending)
	ivRequireBlank(t, total, "quantity", "quantities of different items do not add up")
	ivRequireBlank(t, total, "unit_cost", "not a move")
	ivRequireBlank(t, total, "on_hand", "quantities of different items do not add up")
	if got := ivCurrency(t, res, total, "asset_value"); got == "" {
		t.Errorf("the Total's Asset value has no currency (cells %v), want money", total.Cells)
	}

	sum := b.summary(t, map[string]any{"asOf": ivToday}, reports.Options{})
	ivRequireNum(t, ivTotal(t, sum.Rows), "value", ending)
	for _, g := range ivOfKind(res.Rows, reports.KindGroup) {
		sub := ivOfKind(ivUnder(res.Rows, g), reports.KindSubtotal)
		if len(sub) != 1 {
			t.Fatalf("%s has %d subtotals, want one", g.Label, len(sub))
		}
		ivRequireNum(t, sub[0], "asset_value", ivNum(t, ivGroup(t, sum.Rows, g.Label), "value"))
	}

	paged := ivTotal(t, b.detailPages(t, nil, 3))
	ivRequireNum(t, paged, "value", 2250-800)
	ivRequireNum(t, paged, "asset_value", 12250)
}

// Spec §3.2, §3.3: each report's Item param lists the Inventory items only,
// by name, labelled as the rows are; a pick prints "Item: <labels>" in the
// document header.
func TestInventoryValuationItemsParamOptionsAndHeader(t *testing.T) {
	b := newIVBook(t)
	b.probe(t)
	for _, c := range ivShipped() {
		t.Run(c.name, func(t *testing.T) {
			spec := ivSpec(t, c.shipped)
			options, err := reports.ReadParamOptions(context.Background(), b.app, reports.OptionsRequest{
				Spec: spec, Param: "items", Auth: b.users.readOnly, Headers: readerInfo(b.users.readOnly).Headers, Today: ivToday,
			})
			if err != nil {
				t.Fatalf("the items param's options: %v", err)
			}
			var names []string
			labels := map[string]string{}
			for _, o := range options.Options {
				product := reload(t, b.app, "books_products", o.Value)
				if product.GetString("type") != "inventory" {
					t.Errorf("the Item picker offers %q, a %s item", o.Label, product.GetString("type"))
				}
				names = append(names, strings.ToLower(product.GetString("name")))
				labels[o.Value] = o.Label
			}
			if !slices.IsSorted(names) {
				t.Errorf("the Item picker's options are not by name: %q", names)
			}
			for id, want := range map[string]string{
				b.anchor.Id: "ZZ-ANCHOR · Anchor bolts", b.cable.Id: "AA-CABLE · Cable ties",
				b.bubble.Id: "BUB-1 · Bubble wrap", b.clamps.Id: "CLAMP-1 · Clamps",
			} {
				if labels[id] != want {
					t.Errorf("the Item picker labels %s %q, want %q; options %+v", id, labels[id], want, options.Options)
				}
			}

			params := map[string]any{"items": []string{b.anchor.Id, b.cable.Id}}
			if c.name == "Detail" {
				params["period"] = ivAllDates
			}
			res, err := ivRunErr(t, b.app, c.shipped, b.users.readOnly, params, reports.Options{}, 0)
			if err != nil {
				t.Fatalf("Run: %v", err)
			}
			if !slices.ContainsFunc(res.HeaderLines, func(line string) bool {
				return strings.HasPrefix(line, "Item: ") && strings.Contains(line, "ZZ-ANCHOR · Anchor bolts") && strings.Contains(line, "AA-CABLE · Cable ties")
			}) {
				t.Errorf("header lines = %q, want an \"Item: \" line naming both picked items", res.HeaderLines)
			}
		})
	}
}

// Spec §3.1: an item is "<code> · <name>", the name alone with no code, and an
// inactive item's label ends in " (inactive)" with its row muted, in both
// reports.
func TestInventoryValuationItemLabels(t *testing.T) {
	b := newIVBook(t)
	b.shape(t)
	// The record code guard fills a blank code on every app write, so a blank
	// code is left only by a write past the hooks.
	gloves := b.sbbItem(t, "Gloves", "GLOVE-1", "", 6, 0)
	if _, err := b.app.DB().NewQuery("UPDATE books_products SET code = '' WHERE id = {:id}").
		Bind(dbx.Params{"id": gloves.Id}).Execute(); err != nil {
		t.Fatalf("blank the code of Gloves: %v", err)
	}
	for name, rows := range map[string][]reports.Row{
		"Summary": b.summary(t, nil, reports.Options{}).Rows,
		"Detail":  b.detail(t, map[string]any{"period": ivAllDates}).Rows,
	} {
		labels := ivGroupLabels(rows)
		for _, want := range []string{"ZZ-ANCHOR · Anchor bolts", "Gloves", "DRILL-1 · Drill bits (inactive)"} {
			if !slices.Contains(labels, want) {
				t.Errorf("%s: no item row %q; rows %q", name, want, labels)
			}
		}
		if slices.ContainsFunc(labels, func(l string) bool { return strings.HasPrefix(l, " · ") }) {
			t.Errorf("%s: an item with no code is labelled with a leading separator: %q", name, labels)
		}
		if slices.Contains(labels, "DRILL-1 · Drill bits (inactive)") && !ivGroup(t, rows, "DRILL-1 · Drill bits (inactive)").Muted {
			t.Errorf("%s: the inactive item's row is not muted", name)
		}
	}
}

// Spec §3.1: quantities show at most 2 decimals: the Quantity (Summary) and
// On hand (Detail) columns have scale 2, so a stored 1.005 prints 1.01 in the
// CSV and 2 prints 2.
func TestInventoryValuationQuantitiesHaveTwoDecimals(t *testing.T) {
	b := newIVBook(t)
	frac := b.sbbItem(t, "Fraction", "FR-1", "", 1, 0)
	whole := b.sbbItem(t, "Whole", "WH-1", "", 2, 0)
	// A move past the hooks: the app stores at most 2 decimals.
	if _, err := b.app.DB().NewQuery("UPDATE books_stock_moves SET quantity = 1.005, quantity_after = 1.005 WHERE product = {:p}").
		Bind(dbx.Params{"p": frac.Id}).Execute(); err != nil {
		t.Fatalf("write 1.005 on the fraction's move: %v", err)
	}
	cells := func(text, heading string) map[string]string {
		t.Helper()
		records, err := csv.NewReader(strings.NewReader(strings.TrimPrefix(text, "\xef\xbb\xbf"))).ReadAll()
		if err != nil || len(records) == 0 {
			t.Fatalf("read the CSV: %v\n%s", err, text)
		}
		at := slices.Index(records[0], heading)
		if at < 0 {
			t.Fatalf("no %q column in the CSV heading %q", heading, records[0])
		}
		out := map[string]string{}
		for _, r := range records[1:] {
			if at < len(r) {
				out[r[0]] = r[at]
			}
		}
		return out
	}

	for name, s := range map[string]reports.Shipped{"Summary": inventoryValuationSummaryReport(), "Detail": inventoryValuationDetailReport()} {
		spec := ivSpec(t, s)
		col := "quantity"
		if name == "Detail" {
			col = "on_hand"
		}
		for _, c := range spec.Columns {
			if c.ID == col && (c.Scale == nil || *c.Scale != 2) {
				t.Errorf("%s %s scale = %v, want 2", name, col, c.Scale)
			}
		}
	}

	summary := cells(exportShippedCSV(t, b.app, inventoryValuationSummaryReport(), ivSummaryKey, ivToday, b.users.readOnly, nil), "Quantity")
	if got := summary["FR-1 · Fraction"]; got != "1.01" {
		t.Errorf("Summary CSV Quantity of the fraction = %q, want 1.01", got)
	}
	if got := summary["WH-1 · Whole"]; got != "2" {
		t.Errorf("Summary CSV Quantity of the whole = %q, want 2", got)
	}
	detail := cells(exportShippedCSV(t, b.app, inventoryValuationDetailReport(), ivDetailKey, ivToday, b.users.readOnly,
		map[string]any{"period": ivAllDates, "items": []string{frac.Id, whole.Id}}), "On hand")
	if got := detail["Total FR-1 · Fraction"]; got != "1.01" {
		t.Errorf("Detail CSV On hand of the fraction's subtotal = %q, want 1.01; lines %v", got, detail)
	}
	if got := detail["Total WH-1 · Whole"]; got != "2" {
		t.Errorf("Detail CSV On hand of the whole's subtotal = %q, want 2; lines %v", got, detail)
	}
}

// server/testdata/inventory_report_rules.json, which
// tests/inventory-reports-fixture.test.ts reads too: the item label, the
// move's transaction text and open path, and the natural order of bin names.
type ivRulesFile struct {
	Labels []struct {
		Case     string `json:"case"`
		Code     string `json:"code"`
		Name     string `json:"name"`
		Inactive bool   `json:"inactive"`
		Label    string `json:"label"`
	} `json:"labels"`
	Moves []struct {
		Case           string  `json:"case"`
		Kind           string  `json:"kind"`
		Source         string  `json:"source"`
		Document       string  `json:"document"`
		DocumentNumber string  `json:"documentNumber"`
		Transaction    *string `json:"transaction"`
		Open           *string `json:"open"`
	} `json:"moves"`
	Natural []struct {
		Case   string   `json:"case"`
		Before string   `json:"before"`
		After  string   `json:"after"`
		Same   []string `json:"same"`
	} `json:"natural"`
}

// The shared rule cases against inventoryItemLabel, stockMoveTransaction,
// stockMoveOpenPath (spec §3.1, §3.3, §3.6: a move opens its document by its
// source collection and id, an opening move its adjustment, a source with no
// screen nothing) and reports.NaturalKey (Q23). The formulas run in a report
// over books.stock_moves whose rows are written past the hooks, so each case
// gives the exact kind, source, number and item it names.
func TestInventoryReportRulesSharedCases(t *testing.T) {
	raw, err := os.ReadFile("testdata/inventory_report_rules.json")
	if err != nil {
		t.Fatalf("read testdata/inventory_report_rules.json: %v", err)
	}
	var file ivRulesFile
	if err := json.Unmarshal(raw, &file); err != nil {
		t.Fatalf("parse testdata/inventory_report_rules.json: %v", err)
	}

	b := newIVBook(t)
	seq := 900000
	move := func(product, kind, source, document, number string) {
		t.Helper()
		seq++
		// Past the hooks, so the move names its item's book itself.
		book := reload(t, b.app, "books_products", product).GetString("book")
		if _, err := b.app.DB().Insert(stockMovesCollection, dbx.Params{
			"id": fmt.Sprintf("ivrule%09d", seq), "book": book, "product": product, "date": "2026-11-03", "seq": seq,
			"kind": kind, "source": source, "document": document, "document_number": number,
			"quantity": 1, "value": 240, "quantity_after": 1, "value_after": 240,
		}).Execute(); err != nil {
			t.Fatalf("write a stock move: %v", err)
		}
	}
	movesItem := b.item(t, "Rule cases", "RULE-1", 0, 0)
	for _, c := range file.Moves {
		move(movesItem.Id, c.Kind, c.Source, c.Document, c.DocumentNumber)
	}
	// One item takes each label case in turn: the code guard fills a blank
	// code on an app write, and codes are unique, so two cases with no code
	// cannot be two items.
	labelItem := b.item(t, "Label case", "LC-1", 0, 0)
	const labelDoc = "labelcasedoc001"
	move(labelItem.Id, "receipt", billsCollection, labelDoc, "1")

	spec := &reports.Spec{
		Version: reports.CurrentVersion,
		Source:  stockMovesKey,
		Columns: []reports.Column{
			{ID: "doc", Label: "Document", Path: path("document")},
			{ID: "label", Label: "Item", Formula: inventoryItemLabel(func(names ...string) *reports.Node {
				return fld(append([]string{"product"}, names...)...)
			})},
			{ID: "transaction", Label: "Transaction", Formula: stockMoveTransaction()},
			{ID: "open", Label: "Open", Formula: stockMoveOpenPath()},
		},
	}
	rowsByDoc := func() map[string]reports.Row {
		t.Helper()
		res, err := reports.Run(context.Background(), b.app, reports.Request{
			Spec: spec, Options: reports.Options{Today: ivToday}, Auth: b.users.readOnly,
			Headers: readerInfo(b.users.readOnly).Headers,
		})
		if err != nil {
			t.Fatalf("run the rule cases: %v", err)
		}
		byDoc := map[string]reports.Row{}
		for _, r := range ivOfKind(res.Rows, reports.KindDetail) {
			doc, _ := r.Cells["doc"].(string)
			byDoc[doc] = r
		}
		return byDoc
	}
	text := func(r reports.Row, col string) string {
		s, _ := r.Cells[col].(string)
		return s
	}

	for _, c := range file.Labels {
		if _, err := b.app.DB().NewQuery("UPDATE books_products SET code = {:c}, name = {:n}, inactive = {:i} WHERE id = {:id}").
			Bind(dbx.Params{"c": c.Code, "n": c.Name, "i": c.Inactive, "id": labelItem.Id}).Execute(); err != nil {
			t.Fatalf("write label case %q: %v", c.Case, err)
		}
		r, ok := rowsByDoc()[labelDoc]
		if !ok {
			t.Errorf("label %s: no row", c.Case)
			continue
		}
		if got := text(r, "label"); got != c.Label {
			t.Errorf("label %s: %q, want %q", c.Case, got, c.Label)
		}
	}
	byDoc := rowsByDoc()
	for _, c := range file.Moves {
		r, ok := byDoc[c.Document]
		if !ok {
			t.Errorf("move %s: no row", c.Case)
			continue
		}
		if c.Transaction != nil {
			if got := text(r, "transaction"); got != *c.Transaction {
				t.Errorf("move %s: transaction %q, want %q", c.Case, got, *c.Transaction)
			}
		}
		want := ""
		if c.Open != nil {
			want = *c.Open
		}
		if got := text(r, "open"); got != want {
			t.Errorf("move %s: open %#v, want %q", c.Case, r.Cells["open"], want)
		}
	}
	for _, c := range file.Natural {
		if len(c.Same) == 2 {
			if a, z := reports.NaturalKey(c.Same[0]), reports.NaturalKey(c.Same[1]); a != z {
				t.Errorf("natural %s: %q gives %q and %q gives %q, want one key", c.Case, c.Same[0], a, c.Same[1], z)
			}
			continue
		}
		if a, z := reports.NaturalKey(c.Before), reports.NaturalKey(c.After); a >= z {
			t.Errorf("natural %s: %q (%q) is not before %q (%q)", c.Case, c.Before, a, c.After, z)
		}
	}
}

// Spec §3.1: a Books reader runs each report and sees its rows; a user with
// Books level none sees none. Each run is live: it follows the stock moves
// and the products.
func TestInventoryValuationReaderRunsItLive(t *testing.T) {
	b := newIVBook(t)
	b.probe(t)
	for _, c := range ivShipped() {
		t.Run(c.name, func(t *testing.T) {
			res, err := ivRunErr(t, b.app, c.shipped, b.users.readOnly, nil, reports.Options{}, 0)
			if err != nil {
				t.Fatalf("Run: %v", err)
			}
			if len(ivGroupLabels(res.Rows)) == 0 {
				t.Errorf("the Books reader sees no item row")
			}
			if res.Manual {
				t.Errorf("the run is manual, want a live run")
			}
			for _, topic := range []string{"collection/books_stock_moves", "collection/books_products"} {
				if !slices.Contains(res.Topics, topic) {
					t.Errorf("topics %v, want %s", res.Topics, topic)
				}
			}
			none, err := ivRunErr(t, b.app, c.shipped, b.users.none, nil, reports.Options{}, 0)
			if err != nil {
				t.Fatalf("the run of a user with Books level none was refused (%v); core runs it with the rule's rows", err)
			}
			if len(ivBody(none.Rows)) != 0 {
				t.Errorf("a user with Books level none sees rows %q, want the Total row only", ivLabels(none.Rows))
			}
		})
	}
}

// Spec §3.1: Register ships both reports; core creates each unpublished, and
// Books shares it with every Books reader.
func TestInventoryValuationShippedShared(t *testing.T) {
	reports.ResetForTesting()
	t.Cleanup(reports.ResetForTesting)
	app, _ := newRegisteredApp(t)
	mkUser(t, app, "owner")
	reader := mkUser(t, app, "guest")
	setPkgAccess(t, app, reader, "readonly")
	outsider := mkUser(t, app, "guest")
	if err := reports.ReconcileShipped(app); err != nil {
		t.Fatalf("ReconcileShipped: %v", err)
	}
	if err := reconcileBooksReportShares(app); err != nil {
		t.Fatalf("reconcileBooksReportShares: %v", err)
	}
	for key, title := range map[string]string{
		ivSummaryKey: "Inventory Valuation Summary",
		ivDetailKey:  "Inventory Valuation Detail",
	} {
		row, err := app.FindFirstRecordByFilter("reports", "shipped_key = {:k}", dbx.Params{"k": key})
		if err != nil {
			t.Errorf("no reports row with shipped_key %s: %v", key, err)
			continue
		}
		if row.GetBool("published") {
			t.Errorf("%s published = true, want unpublished", key)
		}
		if row.GetString("title") != title || row.GetString("source") != stockMovesKey || row.GetInt("shipped_revision") != 1 {
			t.Errorf("%s row = %v", key, row.PublicExport())
		}
		requireViewer(t, app, row, reader, "a guest with Books readonly access")
		requireNoShare(t, app, row, outsider, "a guest without Books access")
	}
}

// The scale case: 20,000 stock moves over 200 items. Each report's default
// run, the Detail over All dates and the Summary with every item opened stay
// under ivScaleBar. It starts only with BOOKS_SCALE=1.
func TestInventoryValuationScale(t *testing.T) {
	if os.Getenv("BOOKS_SCALE") != "1" {
		t.Skip("BOOKS_SCALE=1 runs the inventory valuation reports over 20,000 stock moves")
	}
	b := newIVBook(t)
	const itemCount, moveCount = 200, 20000
	items := make([]*core.Record, itemCount)
	for i := range items {
		items[i] = b.sbbItem(t, fmt.Sprintf("Scale item %03d", i), fmt.Sprintf("SC-%03d", i), "", 1000, 0)
	}
	// Each item's opening move is written through the app; the rest are
	// bulk rows past the hooks, copied from one of them.
	sample, err := b.app.FindFirstRecordByFilter(stockMovesCollection, "product = {:p}", dbx.Params{"p": items[0].Id})
	if err != nil {
		t.Fatalf("no opening move of the first scale item: %v", err)
	}
	moves, err := b.app.FindCollectionByNameOrId(stockMovesCollection)
	if err != nil {
		t.Fatal(err)
	}
	cols := []string{"id"}
	for _, name := range moves.Fields.FieldNames() {
		if name != "id" {
			cols = append(cols, name)
		}
	}
	var maxSeq int
	if err := b.app.DB().NewQuery("SELECT COALESCE(MAX(seq), 0) FROM books_stock_moves").Row(&maxSeq); err != nil {
		t.Fatal(err)
	}
	w := newARWriter(t, b.app, map[string][]string{stockMovesCollection: cols})
	start := time.Date(2026, 7, 2, 0, 0, 0, 0, time.UTC)
	for i := range moveCount - itemCount {
		values := map[string]any{}
		for _, c := range cols {
			values[c] = sample.Get(c)
		}
		item := items[i%itemCount]
		kind, source, qty, value := stockKindReceipt, billsCollection, 2.0, int64(800)
		if i%2 == 1 {
			kind, source, qty, value = stockKindSale, invoiceKind.Collection, -1.0, -400
		}
		values["id"] = w.id("m")
		values["product"] = item.Id
		values["date"] = start.AddDate(0, 0, (i/itemCount)%148).Format(time.DateOnly)
		values["seq"] = maxSeq + i + 1
		values["kind"], values["source"], values["document"] = kind, source, w.id("d")
		values["document_number"] = fmt.Sprint(5000 + i)
		values["quantity"], values["value"] = qty, value
		values["created"], values["updated"] = "2026-11-27 09:00:00.000Z", "2026-11-27 09:00:00.000Z"
		w.row(stockMovesCollection, values)
	}
	w.finish()

	// Open every item row by the key core gave it in a first run.
	first, err := ivRunErr(t, b.app, inventoryValuationSummaryReport(), b.users.readOnly, nil, reports.Options{}, 0)
	if err != nil {
		t.Fatalf("Run: %v", err)
	}
	var opened [][]any
	for _, r := range ivOfKind(first.Rows, reports.KindGroup) {
		opened = append(opened, r.GroupKey)
	}
	if len(opened) < itemCount {
		t.Fatalf("the first run has %d item rows, want at least %d", len(opened), itemCount)
	}
	for _, run := range []struct {
		name string
		exec func() error
	}{
		{"Summary default", func() error {
			_, err := ivRunErr(t, b.app, inventoryValuationSummaryReport(), b.users.readOnly, nil, reports.Options{}, 0)
			return err
		}},
		{"Summary every item open", func() error {
			_, err := ivRunErr(t, b.app, inventoryValuationSummaryReport(), b.users.readOnly, nil, reports.Options{Expand: opened}, 0)
			return err
		}},
		{"Detail default", func() error {
			_, err := ivRunErr(t, b.app, inventoryValuationDetailReport(), b.users.readOnly, nil, reports.Options{}, 0)
			return err
		}},
		{"Detail all dates", func() error {
			_, err := ivRunErr(t, b.app, inventoryValuationDetailReport(), b.users.readOnly, map[string]any{"period": ivAllDates}, reports.Options{}, 0)
			return err
		}},
	} {
		if err := run.exec(); err != nil {
			t.Errorf("%s: %v", run.name, err)
			continue
		}
		median := arMedian(func() { _ = run.exec() })
		t.Logf("%s: median %s over %d moves", run.name, median.Round(time.Millisecond), moveCount)
		if median > ivScaleBar {
			t.Errorf("%s: median %s, want at most %s", run.name, median.Round(time.Millisecond), ivScaleBar)
		}
	}
}
