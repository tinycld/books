package books

import (
	"bytes"
	"context"
	"encoding/csv"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"reflect"
	"slices"
	"strings"
	"testing"

	"ganigeorgiev.com/pocketbase/pocketbase/apis"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/dbx"

	"tinycld.org/core/reports"
)

// Stock Status (inventory-reports spec §3.4, §4): one flat row for each item
// and bin of books.bin_stock, with the item's On hand, On PO, Reorder point,
// Status and Preferred vendor, and a Count sheet view with the write-in
// Counted column. Every run is the Books reader's, with a fixed day. The stock
// is written through the app (opening stock, moves between bins, sales,
// bills), so every bin stock writer runs, the row at 0 of a default bin too.

const (
	ssKey   = "books.stock_status"
	ssToday = "2026-11-27"
)

// ssBook is the bin stock env (Aisle 3, Front counter) with Books' report
// sources registered, and the items of the Stock Status book.
type ssBook struct {
	*sbbBook
	shelf, cage                   *core.Record // bins Shelf B, Old cage
	paper                         *core.Record // the vendor Northwest Paper Co.
	gear, hinges, printer, mailer *core.Record
	pumps, setup                  *core.Record
}

func newSSBook(t *testing.T) *ssBook {
	t.Helper()
	return &ssBook{sbbBook: newSBBEnv(t)}
}

// ssItem saves an Inventory item in its default bin bin ("" for none) with
// opening stock of qty on 2026-07-01, or with no opening stock at qty 0.
func (b *ssBook) ssItem(t *testing.T, name, code, bin string, qty, reorder float64) *core.Record {
	t.Helper()
	fields := map[string]any{
		"type": "inventory", "name": name, "code": code, "income_account": b.revenue.Id, "cost": 500,
		"default_bin": bin, "reorder_point": reorder,
	}
	if qty != 0 {
		fields["opening_quantity"], fields["opening_value"], fields["opening_date"] = qty, int64(qty*400), "2026-07-01"
	}
	r, err := newProduct(b.app, fields)
	if err != nil {
		t.Fatalf("save %s: %v", name, err)
	}
	return r
}

func (b *ssBook) preferVendor(t *testing.T, product, vendor *core.Record) {
	t.Helper()
	if err := setFields(t, b.app, "books_products", product.Id, map[string]any{"preferred_vendor": vendor.Id}); err != nil {
		t.Fatalf("give %s a preferred vendor: %v", product.GetString("name"), err)
	}
}

// shape is the Stock Status book:
//   - Anchor bolts (ZZ-ANCHOR, reorder point 8): 10 in Aisle 3, 4 moved to
//     Front counter. An item in two bins, not low.
//   - Cable ties (AA-CABLE): 7 in Aisle 3; preferred vendor Summit IT Services.
//   - Bubble wrap (BUB-1): 5 with no default bin, so in No bin.
//   - Clamps (CLAMP-1): 5 in Aisle 3; its default bin made Front counter, 5
//     sold (Front counter -5), then its default bin made Shelf B: on hand 0,
//     bins that cancel, and a default bin that holds none.
//   - Drill bits (DRILL-1): 2 in Aisle 3, then inactive. Inactive with stock.
//   - Epoxy (EPOXY-1): no stock, default bin Aisle 3, then inactive. Inactive
//     with 0 on hand and 0 on PO.
//   - Gear (GEAR-1): no stock and no default bin.
//   - Hinges (HNG-1): 4 in Old cage, which is then made inactive.
//   - Label printer (PRN-1): no stock, default bin Aisle 3; no stock move.
//   - Mailers (MAIL-1, reorder point 10): 3 in Front counter, 1 moved to Aisle
//     3; preferred vendor Northwest Paper Co. Low, in two bins.
//   - Pumps (PUMP-1): no stock, default bin Aisle 3, then inactive, with 4 on
//     PO.
//   - Setup: a Service item.
func (b *ssBook) shape(t *testing.T) {
	t.Helper()
	b.shelf = mkBin(t, b.app, "Shelf B", false)
	b.cage = mkBin(t, b.app, "Old cage", false)
	b.paper = mkVendor(t, b.app, "Northwest Paper Co.")

	b.anchor = b.ssItem(t, "Anchor bolts", "ZZ-ANCHOR", b.aisle.Id, 10, 8)
	b.transfer(t, b.anchor, b.aisle.Id, b.counter.Id, 4)
	b.cable = b.ssItem(t, "Cable ties", "AA-CABLE", b.aisle.Id, 7, 0)
	b.preferVendor(t, b.cable, b.vendor)
	b.bubble = b.ssItem(t, "Bubble wrap", "BUB-1", "", 5, 0)
	b.clamps = b.ssItem(t, "Clamps", "CLAMP-1", b.aisle.Id, 5, 0)
	setDefaultBin(t, b.app, b.clamps, b.counter.Id)
	b.sell(t, b.clamps, "2026-07-02", 5)
	setDefaultBin(t, b.app, b.clamps, b.shelf.Id)
	b.drill = b.ssItem(t, "Drill bits", "DRILL-1", b.aisle.Id, 2, 0)
	makeProductInactive(t, b.app, b.drill)
	b.epoxy = b.ssItem(t, "Epoxy", "EPOXY-1", b.aisle.Id, 0, 0)
	makeProductInactive(t, b.app, b.epoxy)
	b.gear = b.ssItem(t, "Gear", "GEAR-1", "", 0, 0)
	b.hinges = b.ssItem(t, "Hinges", "HNG-1", b.cage.Id, 4, 0)
	b.printer = b.ssItem(t, "Label printer", "PRN-1", b.aisle.Id, 0, 0)
	b.mailer = b.ssItem(t, "Mailers", "MAIL-1", b.counter.Id, 3, 10)
	b.preferVendor(t, b.mailer, b.paper)
	b.transfer(t, b.mailer, b.counter.Id, b.aisle.Id, 1)
	b.pumps = b.ssItem(t, "Pumps", "PUMP-1", b.aisle.Id, 0, 0)
	makeProductInactive(t, b.app, b.pumps)
	// Books writes quantity_on_po from the open purchase order lines; the
	// write past the hooks gives the stored figure the report reads, with no
	// purchase order book.
	if _, err := b.app.DB().NewQuery("UPDATE books_products SET quantity_on_po = 4 WHERE id = {:id}").
		Bind(dbx.Params{"id": b.pumps.Id}).Execute(); err != nil {
		t.Fatalf("put 4 pumps on PO: %v", err)
	}
	b.setup = mkService(t, b.app, "Setup", b.revenue)
	if err := setFields(t, b.app, "books_bins", b.cage.Id, map[string]any{"inactive": true}); err != nil {
		t.Fatalf("make Old cage inactive: %v", err)
	}
	if !reload(t, b.app, "books_products", b.mailer.Id).GetBool("low_stock") {
		t.Fatal("the mailers are not low; the case needs a low item")
	}
}

func ssRunErr(t *testing.T, app core.App, reader *core.Record, params map[string]any, opts reports.Options) (*reports.Result, error) {
	t.Helper()
	shipped := stockStatusReport()
	spec, info, err := reports.Load(shipped.Spec)
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	given := map[string]json.RawMessage{}
	for id, v := range params {
		given[id] = mustJSON(v)
	}
	if opts.Today == "" {
		opts.Today = ssToday
	}
	return reports.Run(context.Background(), app, reports.Request{
		Spec: spec, Loaded: info, Params: given, Options: opts, Auth: reader,
		Headers: readerInfo(reader).Headers, Live: shipped.Live,
	})
}

func (b *ssBook) run(t *testing.T, params map[string]any) *reports.Result {
	t.Helper()
	return b.runWith(t, params, reports.Options{})
}

func (b *ssBook) runWith(t *testing.T, params map[string]any, opts reports.Options) *reports.Result {
	t.Helper()
	res, err := ssRunErr(t, b.app, b.users.readOnly, params, opts)
	if err != nil {
		t.Fatalf("run Stock Status (params %v): %v", params, err)
	}
	return res
}

// ssLine is a detail row's item label, Bin cell and In bin figure.
type ssLine struct {
	Label string
	Bin   string
	InBin float64
}

func (l ssLine) String() string { return fmt.Sprintf("%s | %s | %v", l.Label, l.Bin, l.InBin) }

func ssDetails(res *reports.Result) []reports.Row {
	var out []reports.Row
	for _, r := range res.Rows {
		if r.Kind == reports.KindDetail {
			out = append(out, r)
		}
	}
	return out
}

func ssLines(t *testing.T, res *reports.Result) []ssLine {
	t.Helper()
	var out []ssLine
	for _, r := range ssDetails(res) {
		bin := ssBinText(r)
		qty, ok := opoQty(t, r, "in_bin")
		if !ok {
			t.Errorf("%s in %s has a blank In bin, want a figure (0 too)", r.Label, bin)
		}
		out = append(out, ssLine{r.Label, bin, qty})
	}
	return out
}

// ssBinText is the text a row's Bin cell shows: the cell's value, or, where
// the value is NULL (no bin), the column's blank text in bin@blank.
func ssBinText(r reports.Row) string {
	if bin, ok := r.Cells["bin"].(string); ok {
		return bin
	}
	blank, _ := r.Cells["bin@blank"].(string)
	return blank
}

func ssLineTexts(lines []ssLine) []string {
	out := make([]string, len(lines))
	for i, l := range lines {
		out[i] = l.String()
	}
	return out
}

func requireSSLines(t *testing.T, res *reports.Result, want []ssLine, what string) {
	t.Helper()
	got := ssLines(t, res)
	if !reflect.DeepEqual(ssLineTexts(got), ssLineTexts(want)) {
		t.Errorf("%s: rows\n  %s\nwant\n  %s", what, strings.Join(ssLineTexts(got), "\n  "), strings.Join(ssLineTexts(want), "\n  "))
	}
}

// ssRowsOf are the detail rows whose label is label.
func ssRowsOf(res *reports.Result, label string) []reports.Row {
	var out []reports.Row
	for _, r := range ssDetails(res) {
		if r.Label == label {
			out = append(out, r)
		}
	}
	return out
}

func ssResolved(t *testing.T, res *reports.Result, id string) reports.ResolvedParam {
	t.Helper()
	for _, p := range res.Params {
		if p.ID == id {
			return p
		}
	}
	t.Fatalf("the run resolved no param %s; params %+v", id, res.Params)
	return reports.ResolvedParam{}
}

func ssColumnIDs(res *reports.Result) []string {
	out := make([]string, len(res.Columns))
	for i, c := range res.Columns {
		out[i] = c.ID
	}
	return out
}

func ssColumnShapes(res *reports.Result) json.RawMessage {
	out := make([]map[string]string, len(res.Columns))
	for i, c := range res.Columns {
		out[i] = map[string]string{"id": c.ID, "label": c.Label}
	}
	return mustJSON(out)
}

// ssSpecFile is server/testdata/stock_status_spec.json, which
// tests/inventory-reports-fixture.test.ts reads too.
type ssSpecFile struct {
	Key               string          `json:"key"`
	Title             string          `json:"title"`
	Description       string          `json:"description"`
	EmptyText         string          `json:"emptyText"`
	LowStockWords     string          `json:"lowStockWords"`
	Params            json.RawMessage `json:"params"`
	Columns           json.RawMessage `json:"columns"`
	CountSheetColumns json.RawMessage `json:"countSheetColumns"`
	Display           json.RawMessage `json:"display"`
}

func readSSSpecFile(t *testing.T) ssSpecFile {
	t.Helper()
	raw, err := os.ReadFile("testdata/stock_status_spec.json")
	if err != nil {
		t.Fatalf("read testdata/stock_status_spec.json: %v", err)
	}
	var file ssSpecFile
	if err := json.Unmarshal(raw, &file); err != nil {
		t.Fatalf("parse testdata/stock_status_spec.json: %v", err)
	}
	return file
}

// ssExport is the export of the shipped Stock Status as the Books reader in
// format (csv, pdf), through core's export endpoint.
func (b *ssBook) export(t *testing.T, format string, params map[string]any) []byte {
	t.Helper()
	// The CSV export ships the report and Books' shares on the app first.
	text := exportShippedCSV(t, b.app, stockStatusReport(), ssKey, ssToday, b.users.readOnly, params)
	if format == "csv" {
		return []byte(text)
	}
	row, err := b.app.FindFirstRecordByFilter("reports", "shipped_key = {:k}", dbx.Params{"k": ssKey})
	if err != nil {
		t.Fatalf("no reports row with shipped_key %s: %v", ssKey, err)
	}
	given := map[string]json.RawMessage{}
	for id, v := range params {
		given[id] = mustJSON(v)
	}
	body := mustJSON(map[string]any{
		"reportId": row.Id, "format": format, "params": given,
		"options": map[string]any{"today": ssToday},
	})
	router, err := apis.NewRouter(b.app)
	if err != nil {
		t.Fatal(err)
	}
	var out []byte
	err = b.app.OnServe().Trigger(&core.ServeEvent{App: b.app, Router: router}, func(e *core.ServeEvent) error {
		mux, err := e.Router.BuildMux()
		if err != nil {
			return err
		}
		req := httptest.NewRequest(http.MethodPost, "/api/reports/export", bytes.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Authorization", tokenFor(t, b.users.readOnly))
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, req)
		if rec.Code != http.StatusOK {
			return fmt.Errorf("export %s: status %d, want 200; body: %s", format, rec.Code, rec.Body.String())
		}
		out = rec.Body.Bytes()
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	return out
}

func ssCSV(t *testing.T, text []byte) [][]string {
	t.Helper()
	records, err := csv.NewReader(strings.NewReader(strings.TrimPrefix(string(text), "\xef\xbb\xbf"))).ReadAll()
	if err != nil || len(records) == 0 {
		t.Fatalf("read the CSV: %v\n%s", err, text)
	}
	return records
}

// Spec §3.1, §3.4: the key, title and description (the fixture's, through the
// shared file), unpublished at revision 1; the sources pass core's check; the
// spec loads and passes Validate over books.bin_stock, flat (no group) with no
// Total row; every SELECT of one run passes EXPLAIN QUERY PLAN.
func TestStockStatusSpecLoadsValidatesAndExplains(t *testing.T) {
	b := newSSBook(t)
	if err := reports.CheckSources(b.app); err != nil {
		t.Fatalf("CheckSources: %v", err)
	}
	file := readSSSpecFile(t)
	shipped := stockStatusReport()
	if shipped.Key != ssKey || file.Key != ssKey {
		t.Errorf("key = %q (file %q), want %s", shipped.Key, file.Key, ssKey)
	}
	if shipped.Title != file.Title {
		t.Errorf("title = %q, want %q", shipped.Title, file.Title)
	}
	if shipped.Description != file.Description {
		t.Errorf("description = %q, want %q", shipped.Description, file.Description)
	}
	if !shipped.Unpublished || shipped.Revision != 1 {
		t.Errorf("unpublished %v revision %d, want an unpublished shipped report at revision 1", shipped.Unpublished, shipped.Revision)
	}
	spec, _, err := reports.Load(shipped.Spec)
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	if spec.Source != "books.bin_stock" {
		t.Errorf("source = %q, want books.bin_stock", spec.Source)
	}
	if err := reports.Validate(b.app, spec); err != nil {
		t.Fatalf("Validate: %v", err)
	}
	if len(spec.Groups) != 0 {
		t.Errorf("%d group levels, want a flat list", len(spec.Groups))
	}
	if !spec.NoTotal {
		t.Errorf("noTotal = false, want no Total row (quantities of different items do not add up)")
	}

	b.shape(t)
	for _, params := range []map[string]any{nil, {"view": "count", "order": "bin"}} {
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
			res, runErr = ssRunErr(t, b.app, b.users.readOnly, params, reports.Options{})
		})
		if runErr != nil {
			t.Fatalf("Run %v: %v", params, runErr)
		}
		if len(ssDetails(res)) == 0 {
			t.Fatalf("the run %v has no rows", params)
		}
		if len(statements) == 0 {
			t.Fatalf("the run %v recorded no SELECT statement", params)
		}
		// explainStatements fails the test on a statement EXPLAIN QUERY PLAN refuses.
		if steps := explainStatements(t, b.app, statements); len(steps) == 0 {
			t.Errorf("EXPLAIN QUERY PLAN gave no step for %d statements", len(statements))
		}
	}
}

// The Go shipped report and tests/inventory-reports-fixture.test.ts hold the
// same empty text, params (ids, labels, headers, defaults, options), result
// columns of each view, and display, through the one spec file.
func TestStockStatusMatchesSharedSpecFile(t *testing.T) {
	file := readSSSpecFile(t)
	spec, _, err := reports.Load(stockStatusReport().Spec)
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	if spec.EmptyText != file.EmptyText {
		t.Errorf("emptyText = %q, want %q", spec.EmptyText, file.EmptyText)
	}
	if got := ivParamShapes(spec.Params); !jsonEqual(t, got, string(file.Params)) {
		t.Errorf("params =\n%s\nwant testdata/stock_status_spec.json params\n%s", got, file.Params)
	}
	if got := mustJSON(spec.Display); !jsonEqual(t, got, string(file.Display)) {
		t.Errorf("display =\n%s\nwant testdata/stock_status_spec.json display\n%s", got, file.Display)
	}
	b := newSSBook(t)
	b.shape(t)
	if got := ssColumnShapes(b.run(t, nil)); !jsonEqual(t, got, string(file.Columns)) {
		t.Errorf("Stock status columns =\n%s\nwant testdata/stock_status_spec.json columns\n%s", got, file.Columns)
	}
	if got := ssColumnShapes(b.run(t, map[string]any{"view": "count"})); !jsonEqual(t, got, string(file.CountSheetColumns)) {
		t.Errorf("Count sheet columns =\n%s\nwant testdata/stock_status_spec.json countSheetColumns\n%s", got, file.CountSheetColumns)
	}
}

// Spec §3.4: one row for each item and bin. An item in two bins has two rows
// whose In bin figures add up to its On hand; stock in no bin is "No bin"; an
// item with 0 on hand has a row at 0 in its default bin ("No bin" with none),
// before any stock move too; bins that cancel show both rows and the default
// bin's row at 0; an inactive bin's name ends in " (inactive)"; a Service item
// has no row; a row opens the item page.
func TestStockStatusRows(t *testing.T) {
	b := newSSBook(t)
	b.shape(t)
	if n, err := b.app.CountRecords(stockMovesCollection, dbx.HashExp{"product": b.printer.Id}); err != nil || n != 0 {
		t.Fatalf("the label printer has %d stock moves (err %v), want none", n, err)
	}
	res := b.run(t, nil)

	requireSSLines(t, res, []ssLine{
		{"ZZ-ANCHOR · Anchor bolts", "Aisle 3", 6},
		{"ZZ-ANCHOR · Anchor bolts", "Front counter", 4},
		{"BUB-1 · Bubble wrap", "No bin", 5},
		{"AA-CABLE · Cable ties", "Aisle 3", 7},
		{"CLAMP-1 · Clamps", "Aisle 3", 5},
		{"CLAMP-1 · Clamps", "Front counter", -5},
		{"CLAMP-1 · Clamps", "Shelf B", 0},
		{"DRILL-1 · Drill bits (inactive)", "Aisle 3", 2},
		{"GEAR-1 · Gear", "No bin", 0},
		{"HNG-1 · Hinges", "Old cage (inactive)", 4},
		{"PRN-1 · Label printer", "Aisle 3", 0},
		{"MAIL-1 · Mailers", "Aisle 3", 1},
		{"MAIL-1 · Mailers", "Front counter", 2},
		{"PUMP-1 · Pumps (inactive)", "Aisle 3", 0},
		// The env's Widget: an Inventory item made with no stock and no
		// default bin, so its row at 0 is in No bin.
		{"WIDGET · Widget", "No bin", 0},
	}, "the default run")

	// Revise 1 item 1: a row with no bin keeps a NULL Bin value and shows the
	// column's blank text "No bin" (bin@blank), so a heading sort puts it last;
	// a real bin's cell is its name, with the inactive mark.
	for _, label := range []string{"BUB-1 · Bubble wrap", "GEAR-1 · Gear", "WIDGET · Widget"} {
		for _, r := range ssRowsOf(res, label) {
			if v, has := r.Cells["bin"]; !has || v != nil {
				t.Errorf("%s: Bin = %#v (present %v), want a NULL value for no bin", label, v, has)
			}
			if got := r.Cells["bin@blank"]; got != noBinLabel {
				t.Errorf("%s: bin@blank = %#v, want %q", label, got, noBinLabel)
			}
		}
	}
	for _, r := range ssRowsOf(res, "HNG-1 · Hinges") {
		if got := r.Cells["bin"]; got != "Old cage (inactive)" {
			t.Errorf("Hinges: Bin = %#v, want the inactive bin's name with its mark", got)
		}
		if got, has := r.Cells["bin@blank"]; has {
			t.Errorf("Hinges: bin@blank = %#v, want no blank text beside a real bin", got)
		}
	}

	// The In bin figures of an item's rows add up to its On hand, which each
	// of its rows shows.
	byItem := map[string][]reports.Row{}
	for _, r := range ssDetails(res) {
		byItem[r.Label] = append(byItem[r.Label], r)
	}
	for label, rows := range byItem {
		var sum int64
		for _, r := range rows {
			qty, _ := opoQty(t, r, "in_bin")
			sum += qtyHundredths(qty)
			onHand, ok := opoQty(t, r, "on_hand")
			if !ok {
				t.Errorf("%s in %v has a blank On hand", label, r.Cells["bin"])
			}
			first, _ := opoQty(t, rows[0], "on_hand")
			if onHand != first {
				t.Errorf("%s: On hand %v in %v, %v in %v; want the item's one figure on each row", label, onHand, r.Cells["bin"], first, rows[0].Cells["bin"])
			}
		}
		onHand, _ := opoQty(t, rows[0], "on_hand")
		if sum != qtyHundredths(onHand) {
			t.Errorf("%s: In bin adds up to %v, On hand is %v", label, qtyFromHundredths(sum), onHand)
		}
	}
	if got := ssRowsOf(res, "ZZ-ANCHOR · Anchor bolts"); len(got) == 2 {
		ivRequireNum(t, got[0], "on_hand", 10)
	}

	opens := map[string]string{
		"ZZ-ANCHOR · Anchor bolts": "books/products/" + b.anchor.Id,
		"BUB-1 · Bubble wrap":      "books/products/" + b.bubble.Id,
		"GEAR-1 · Gear":            "books/products/" + b.gear.Id,
		"PRN-1 · Label printer":    "books/products/" + b.printer.Id,
		"MAIL-1 · Mailers":         "books/products/" + b.mailer.Id,
	}
	for _, r := range ssDetails(res) {
		if want, ok := opens[r.Label]; ok && r.Open != want {
			t.Errorf("%s in %v opens %q, want %q", r.Label, r.Cells["bin"], r.Open, want)
		}
	}
	for _, r := range res.Rows {
		if r.Kind != reports.KindDetail {
			t.Errorf("row %q is a %s row, want item rows only (no group, no Total)", r.Label, r.Kind)
		}
		if strings.Contains(r.Label, "Setup") {
			t.Errorf("row %q: a Service item is in the report", r.Label)
		}
	}
}

// Spec §3.4 Show: "All items" leaves out an inactive item with 0 on hand and 0
// on PO and keeps an inactive item with stock or with a quantity on PO; "Low
// stock only" lists every row of each low item and no other row.
func TestStockStatusShow(t *testing.T) {
	b := newSSBook(t)
	b.shape(t)
	all := b.run(t, map[string]any{"show": "all"})
	if rows := ssRowsOf(all, "EPOXY-1 · Epoxy (inactive)"); len(rows) != 0 {
		t.Errorf("All items lists the inactive Epoxy with 0 on hand and 0 on PO: %d rows", len(rows))
	}
	if rows := ssRowsOf(all, "DRILL-1 · Drill bits (inactive)"); len(rows) != 1 {
		t.Errorf("All items lists %d rows of the inactive Drill bits with stock, want 1", len(rows))
	}
	if rows := ssRowsOf(all, "PUMP-1 · Pumps (inactive)"); len(rows) != 1 {
		t.Errorf("All items lists %d rows of the inactive Pumps with 4 on PO, want 1", len(rows))
	}
	requireSSLines(t, b.run(t, map[string]any{"show": "low"}), []ssLine{
		{"MAIL-1 · Mailers", "Aisle 3", 1},
		{"MAIL-1 · Mailers", "Front counter", 2},
	}, "Low stock only")
}

// Spec §3.4: with a Bin pick only the rows of the picked bins show, and the
// header names them; with a Vendor pick only the rows of the items whose
// preferred vendor is picked show, and the header names it.
func TestStockStatusBinAndVendorPicks(t *testing.T) {
	b := newSSBook(t)
	b.shape(t)
	aisle := b.run(t, map[string]any{"bins": []string{b.aisle.Id}})
	requireSSLines(t, aisle, []ssLine{
		{"ZZ-ANCHOR · Anchor bolts", "Aisle 3", 6},
		{"AA-CABLE · Cable ties", "Aisle 3", 7},
		{"CLAMP-1 · Clamps", "Aisle 3", 5},
		{"DRILL-1 · Drill bits (inactive)", "Aisle 3", 2},
		{"PRN-1 · Label printer", "Aisle 3", 0},
		{"MAIL-1 · Mailers", "Aisle 3", 1},
		{"PUMP-1 · Pumps (inactive)", "Aisle 3", 0},
	}, "Bin Aisle 3")
	if !slices.Contains(aisle.HeaderLines, "Bin: Aisle 3") {
		t.Errorf("header lines = %q, want \"Bin: Aisle 3\"", aisle.HeaderLines)
	}
	inactive := b.run(t, map[string]any{"bins": []string{b.cage.Id}})
	requireSSLines(t, inactive, []ssLine{{"HNG-1 · Hinges", "Old cage (inactive)", 4}}, "Bin Old cage")

	vendor := b.run(t, map[string]any{"vendors": []string{b.vendor.Id}})
	requireSSLines(t, vendor, []ssLine{{"AA-CABLE · Cable ties", "Aisle 3", 7}}, "Vendor Summit IT Services")
	if !slices.Contains(vendor.HeaderLines, "Vendor: Summit IT Services") {
		t.Errorf("header lines = %q, want \"Vendor: Summit IT Services\"", vendor.HeaderLines)
	}
}

// Spec §3.4 Columns: On PO and Reorder point are blank at 0; Status says "Low
// stock" on each row of a low item and is blank on the others; Preferred
// vendor is the vendor's display name, blank with none.
func TestStockStatusColumns(t *testing.T) {
	b := newSSBook(t)
	b.shape(t)
	words := readSSSpecFile(t).LowStockWords
	res := b.run(t, nil)
	for _, r := range ssDetails(res) {
		isLow := r.Label == "MAIL-1 · Mailers"
		if isLow {
			ivRequireText(t, r, "status", words)
		} else {
			ivRequireBlank(t, r, "status", "the item is not low")
		}
	}
	anchor := ssRowsOf(res, "ZZ-ANCHOR · Anchor bolts")
	cable := ssRowsOf(res, "AA-CABLE · Cable ties")
	pumps := ssRowsOf(res, "PUMP-1 · Pumps (inactive)")
	mailers := ssRowsOf(res, "MAIL-1 · Mailers")
	bubble := ssRowsOf(res, "BUB-1 · Bubble wrap")
	if len(anchor) != 2 || len(cable) != 1 || len(pumps) != 1 || len(mailers) != 2 || len(bubble) != 1 {
		t.Fatalf("rows: anchor %d, cable %d, pumps %d, mailers %d, bubble %d; want 2, 1, 1, 2, 1",
			len(anchor), len(cable), len(pumps), len(mailers), len(bubble))
	}
	ivRequireBlank(t, anchor[0], "on_po", "0 on PO")
	ivRequireNum(t, pumps[0], "on_po", 4)
	ivRequireNum(t, anchor[0], "reorder_point", 8)
	ivRequireBlank(t, cable[0], "reorder_point", "a reorder point of 0")
	ivRequireText(t, cable[0], "vendor", "Summit IT Services")
	ivRequireText(t, mailers[0], "vendor", "Northwest Paper Co.")
	ivRequireBlank(t, bubble[0], "vendor", "no preferred vendor")
}

// Spec §3.4: a run with no params resolves View to "status", Show to "all"
// and Order to "name", and leaves Bin and Vendor unset (every bin, every
// vendor).
func TestStockStatusParamDefaults(t *testing.T) {
	b := newSSBook(t)
	b.shape(t)
	res := b.run(t, nil)
	for id, want := range map[string]string{"view": "status", "show": "all", "order": "name"} {
		if got := ssResolved(t, res, id).Value; got != want {
			t.Errorf("%s = %#v, want %q", id, got, want)
		}
	}
	for _, id := range []string{"bins", "vendors"} {
		if got := ssResolved(t, res, id); !got.Unset {
			t.Errorf("%s = %+v, want unset", id, got)
		}
	}
}

// Spec §3.1: In bin prints at most 2 decimals: a stored 1.005 prints 1.01 in
// the CSV, and 2 prints 2.
func TestStockStatusInBinHasTwoDecimals(t *testing.T) {
	b := newSSBook(t)
	frac := b.ssItem(t, "Fraction", "FR-1", b.aisle.Id, 1, 0)
	b.ssItem(t, "Whole", "WH-1", b.aisle.Id, 2, 0)
	// A bin stock row past the hooks: the app stores at most 2 decimals.
	if _, err := b.app.DB().NewQuery("UPDATE books_bin_stock SET quantity = 1.005 WHERE product = {:p}").
		Bind(dbx.Params{"p": frac.Id}).Execute(); err != nil {
		t.Fatalf("write 1.005 in the fraction's bin: %v", err)
	}
	records := ssCSV(t, b.export(t, "csv", nil))
	at := slices.Index(records[0], "In bin")
	if at < 0 {
		t.Fatalf("no In bin column in the CSV heading %q", records[0])
	}
	got := map[string]string{}
	for _, r := range records[1:] {
		if at < len(r) {
			got[r[0]] = r[at]
		}
	}
	if got["FR-1 · Fraction"] != "1.01" {
		t.Errorf("CSV In bin of the fraction = %q, want 1.01; lines %v", got["FR-1 · Fraction"], got)
	}
	if got["WH-1 · Whole"] != "2" {
		t.Errorf("CSV In bin of the whole = %q, want 2; lines %v", got["WH-1 · Whole"], got)
	}
}

// ssOrderBook is the book of the Order cases: bins whose plain text order and
// natural order differ ("A-2", "A-10", "a-3"), a bin "Z-1" after "No bin" in
// plain text order, and an inactive Front counter.
type ssOrderBook struct {
	*ssBook
	a2, a10, a3, z1                        *core.Record
	washers, bolts, nuts, zinc, brass, pin *core.Record
}

// newSSOrderBook:
//   - Washers (W-1): 3 in No bin, then its default bin made A-10 and 6
//     bought (A-10), 2 of them moved to A-2. Rows A-2, A-10 and No bin.
//   - Bolts (B-9): 4 in a-3. Nuts (N-1): 1 in A-2. Pins (P-1): 1 in Z-1.
//   - Zinc plates (ZN-1): 2 in A-10. Brass rods (no code): 2 in No bin.
func newSSOrderBook(t *testing.T) *ssOrderBook {
	t.Helper()
	b := &ssOrderBook{ssBook: newSSBook(t)}
	b.a2 = mkBin(t, b.app, "A-2", false)
	b.a10 = mkBin(t, b.app, "A-10", false)
	b.a3 = mkBin(t, b.app, "a-3", false)
	b.z1 = mkBin(t, b.app, "Z-1", false)

	b.washers = b.ssItem(t, "Washers", "W-1", "", 3, 0)
	setDefaultBin(t, b.app, b.washers, b.a10.Id)
	b.buy(t, b.washers, "2026-07-02", 6, 400)
	b.transfer(t, b.washers, b.a10.Id, b.a2.Id, 2)
	b.bolts = b.ssItem(t, "Bolts", "B-9", b.a3.Id, 4, 0)
	b.nuts = b.ssItem(t, "Nuts", "N-1", b.a2.Id, 1, 0)
	b.pin = b.ssItem(t, "Pins", "P-1", b.z1.Id, 1, 0)
	b.zinc = b.ssItem(t, "Zinc plates", "ZN-1", b.a10.Id, 2, 0)
	b.brass = b.ssItem(t, "Brass rods", "BRASS-1", "", 2, 0)
	// The record code guard fills a blank code on every app write, so a blank
	// code is left only by a write past the hooks; the unique code index
	// holds one blank code at most.
	if _, err := b.app.DB().NewQuery("UPDATE books_products SET code = '' WHERE id = {:id}").
		Bind(dbx.Params{"id": b.brass.Id}).Execute(); err != nil {
		t.Fatalf("blank the code of the brass rods: %v", err)
	}
	if err := setFields(t, b.app, "books_bins", b.counter.Id, map[string]any{"inactive": true}); err != nil {
		t.Fatalf("make Front counter inactive: %v", err)
	}
	return b
}

// Spec §3.4 Order (Q20, Q23): "Item name" and "Item code" order the items (an
// item with no code first under "Item code", ties by name), then the item's
// rows by bin in natural order, "No bin" last; "Bin" orders the bins in
// natural order (A-2, a-3, A-10), "No bin" last, then the items by name.
func TestStockStatusOrder(t *testing.T) {
	b := newSSOrderBook(t)
	washers := []ssLine{
		{"W-1 · Washers", "A-2", 2},
		{"W-1 · Washers", "A-10", 4},
		{"W-1 · Washers", "No bin", 3},
		// The env's Widget: no stock and no default bin, its row at 0.
		{"WIDGET · Widget", "No bin", 0},
	}
	byName := append(append([]ssLine{
		{"B-9 · Bolts", "a-3", 4},
		{"Brass rods", "No bin", 2},
		{"N-1 · Nuts", "A-2", 1},
		{"P-1 · Pins", "Z-1", 1},
	}, washers...), ssLine{"ZN-1 · Zinc plates", "A-10", 2})
	requireSSLines(t, b.run(t, map[string]any{"order": "name"}), byName, "Order Item name")
	requireSSLines(t, b.run(t, nil), byName, "no Order")

	byCode := append(append([]ssLine{
		{"Brass rods", "No bin", 2},
		{"B-9 · Bolts", "a-3", 4},
		{"N-1 · Nuts", "A-2", 1},
		{"P-1 · Pins", "Z-1", 1},
	}, washers...), ssLine{"ZN-1 · Zinc plates", "A-10", 2})
	requireSSLines(t, b.run(t, map[string]any{"order": "code"}), byCode, "Order Item code")

	requireSSLines(t, b.run(t, map[string]any{"order": "bin"}), []ssLine{
		{"N-1 · Nuts", "A-2", 1},
		{"W-1 · Washers", "A-2", 2},
		{"B-9 · Bolts", "a-3", 4},
		{"W-1 · Washers", "A-10", 4},
		{"ZN-1 · Zinc plates", "A-10", 2},
		{"P-1 · Pins", "Z-1", 1},
		{"Brass rods", "No bin", 2},
		{"W-1 · Washers", "No bin", 3},
		{"WIDGET · Widget", "No bin", 0},
	}, "Order Bin")
}

// Spec §3.4 line 98 (eval-gate revise 1): a sort from the Bin heading (core's
// viewer sort) is in natural order, "No bin" last, in both directions:
// ascending A-2, a-3, A-10, Z-1, then the No bin rows; descending Z-1, A-10,
// a-3, A-2, then the No bin rows. The Order param is Item name, so the order
// comes from the heading sort, not from Order = Bin.
func TestStockStatusViewerSortOnBin(t *testing.T) {
	b := newSSOrderBook(t)
	for _, c := range []struct {
		dir  string
		bins []string
	}{
		{"asc", []string{"A-2", "a-3", "A-10", "Z-1", "No bin"}},
		{"desc", []string{"Z-1", "A-10", "a-3", "A-2", "No bin"}},
	} {
		res := b.runWith(t, map[string]any{"order": "name"}, reports.Options{Sort: []reports.ViewSort{{Col: "bin", Dir: c.dir}}})
		lines := ssLines(t, res)
		var bins []string
		for _, l := range lines {
			if len(bins) == 0 || bins[len(bins)-1] != l.Bin {
				bins = append(bins, l.Bin)
			}
		}
		if !reflect.DeepEqual(bins, c.bins) {
			t.Errorf("a %s sort from the Bin heading gives the bins %q, want %q (natural order, No bin last); rows\n  %s",
				c.dir, bins, c.bins, strings.Join(ssLineTexts(lines), "\n  "))
		}
	}
}

// Spec §3.4 (eval-gate revise 1): the Bin param lists the bins by name in
// natural order ("A-2", "a-3", "A-10", "Z-1"), an inactive bin included.
func TestStockStatusBinParamOptions(t *testing.T) {
	b := newSSOrderBook(t)
	spec, _, err := reports.Load(stockStatusReport().Spec)
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	options, err := reports.ReadParamOptions(context.Background(), b.app, reports.OptionsRequest{
		Spec: spec, Param: "bins", Auth: b.users.readOnly, Headers: readerInfo(b.users.readOnly).Headers, Today: ssToday,
	})
	if err != nil {
		t.Fatalf("the bins param's options: %v", err)
	}
	var labels []string
	for _, o := range options.Options {
		labels = append(labels, o.Label)
	}
	var named []string
	for _, l := range labels {
		if slices.Contains([]string{"A-2", "a-3", "A-10", "Z-1"}, l) {
			named = append(named, l)
		}
	}
	if want := []string{"A-2", "a-3", "A-10", "Z-1"}; !reflect.DeepEqual(named, want) {
		t.Errorf("the Bin options are %q, want %q in that order (natural order)", labels, want)
	}
	if !slices.ContainsFunc(labels, func(l string) bool { return strings.HasPrefix(l, "Front counter") }) {
		t.Errorf("the Bin options are %q, want the inactive Front counter too", labels)
	}
}

// Spec §3.4 Count sheet (Q22): View = Count sheet gives the label, Bin, In
// bin and the write-in Counted (null on each row), and none of On hand, On
// PO, Reorder point, Status, Preferred vendor; its rows and their order are
// the Stock status view's for the same params; a viewer sort on On hand, which
// the view leaves out, is not refused and keeps the Order.
func TestStockStatusCountSheet(t *testing.T) {
	b := newSSBook(t)
	b.shape(t)
	for _, order := range []string{"name", "bin"} {
		count := b.run(t, map[string]any{"view": "count", "order": order})
		if got, want := ssColumnIDs(count), []string{"name", "bin", "in_bin", "counted"}; !reflect.DeepEqual(got, want) {
			t.Errorf("Count sheet (order %s) columns = %q, want %q", order, got, want)
		}
		if c := resultColumn(t, count, "counted"); !c.WriteIn {
			t.Errorf("Counted is not a write-in column: %+v", c)
		}
		for _, r := range ssDetails(count) {
			if v, has := r.Cells["counted"]; !has || v != nil {
				t.Errorf("%s in %v: Counted = %#v (present %v), want a null cell to write on", r.Label, r.Cells["bin"], v, has)
			}
			for _, gone := range []string{"on_hand", "on_po", "reorder_point", "status", "vendor"} {
				if v, has := r.Cells[gone]; has {
					t.Errorf("%s in %v has a %s cell %#v, want the column out of the Count sheet", r.Label, r.Cells["bin"], gone, v)
				}
			}
		}
		status := b.run(t, map[string]any{"view": "status", "order": order})
		if got, want := ssLineTexts(ssLines(t, count)), ssLineTexts(ssLines(t, status)); !reflect.DeepEqual(got, want) {
			t.Errorf("order %s: the Count sheet rows\n  %s\nwant the Stock status rows\n  %s", order, strings.Join(got, "\n  "), strings.Join(want, "\n  "))
		}
	}

	plain := b.run(t, map[string]any{"view": "count", "order": "bin"})
	sorted, err := ssRunErr(t, b.app, b.users.readOnly, map[string]any{"view": "count", "order": "bin"},
		reports.Options{Sort: []reports.ViewSort{{Col: "on_hand", Dir: "desc"}}})
	if err != nil {
		t.Fatalf("a Count sheet run with a heading sort on On hand was refused: %v", err)
	}
	if got, want := ssLineTexts(ssLines(t, sorted)), ssLineTexts(ssLines(t, plain)); !reflect.DeepEqual(got, want) {
		t.Errorf("the heading sort on On hand moved the Count sheet rows:\n  %s\nwant the Order's\n  %s", strings.Join(got, "\n  "), strings.Join(want, "\n  "))
	}
}

// Spec §3.4 Count sheet: the CSV has the four headings and an empty Counted
// cell on each row; the PDF has Counted and none of the left-out columns.
func TestStockStatusCountSheetExports(t *testing.T) {
	b := newSSBook(t)
	b.shape(t)
	params := map[string]any{"view": "count", "order": "bin"}
	records := ssCSV(t, b.export(t, "csv", params))
	if want := []string{"Item", "Bin", "In bin", "Counted"}; !reflect.DeepEqual(records[0], want) {
		t.Errorf("the CSV heading line = %q, want %q", records[0], want)
	}
	if len(records) < 2 {
		t.Fatalf("the CSV has no row: %q", records)
	}
	for _, r := range records[1:] {
		if len(r) != 4 {
			t.Errorf("CSV line %q has %d fields, want 4", r, len(r))
			continue
		}
		if r[3] != "" {
			t.Errorf("CSV line %q: Counted = %q, want an empty cell", r, r[3])
		}
	}

	pdf := b.export(t, "pdf", params)
	if !bytes.HasPrefix(pdf, []byte("%PDF")) {
		t.Fatalf("the PDF export does not start with %%PDF: %q", pdf[:min(len(pdf), 16)])
	}
	_, text := extractPDFText(t, pdf)
	if !strings.Contains(text, "Counted") {
		t.Errorf("the Count sheet PDF has no Counted heading:\n%s", text)
	}
	for _, gone := range []string{"On hand", "On PO", "Reorder point", "Preferred vendor"} {
		if strings.Contains(text, gone) {
			t.Errorf("the Count sheet PDF has %q, want the column out of it:\n%s", gone, text)
		}
	}
	// The title "Stock Status" holds the word Status, so the left-out Status
	// column is read from its cells: the low Mailers' "Low stock" prints in the
	// Stock status view's PDF and not in the Count sheet's.
	const lowWords = "Low stock"
	_, statusText := extractPDFText(t, b.export(t, "pdf", map[string]any{"view": "status", "order": "bin"}))
	if !strings.Contains(statusText, lowWords) {
		t.Fatalf("the Stock status PDF has no %q; the case needs the low Mailers' Status cell:\n%s", lowWords, statusText)
	}
	if strings.Contains(text, lowWords) {
		t.Errorf("the Count sheet PDF has %q, want the Status column out of it:\n%s", lowWords, text)
	}
}

// Spec §3.4 (Q8, core change 1): the Status and On hand cells of each row of
// a low item carry the warning tone, the others none; the CSV has the words
// "Low stock" and no tone.
func TestStockStatusTone(t *testing.T) {
	b := newSSBook(t)
	b.shape(t)
	res := b.run(t, nil)
	for _, r := range ssDetails(res) {
		isLow := r.Label == "MAIL-1 · Mailers"
		for _, col := range []string{"status", "on_hand"} {
			tone, has := r.Cells[col+"@tone"]
			if isLow && tone != "warning" {
				t.Errorf("%s in %v: %s@tone = %#v, want warning", r.Label, r.Cells["bin"], col, tone)
			}
			if !isLow && has {
				t.Errorf("%s in %v: %s@tone = %#v, want none (not low)", r.Label, r.Cells["bin"], col, tone)
			}
		}
	}
	text := string(b.export(t, "csv", nil))
	records := ssCSV(t, []byte(text))
	at := slices.Index(records[0], "Status")
	if at < 0 {
		t.Fatalf("no Status column in the CSV heading %q", records[0])
	}
	lows := 0
	for _, r := range records[1:] {
		if r[0] == "MAIL-1 · Mailers" {
			lows++
			if r[at] != "Low stock" {
				t.Errorf("CSV line %q: Status = %q, want Low stock", r, r[at])
			}
		}
	}
	if lows != 2 {
		t.Errorf("%d CSV lines of the mailers, want 2", lows)
	}
	if strings.Contains(strings.ToLower(text), "warning") {
		t.Errorf("the CSV carries the tone:\n%s", text)
	}
}

// Spec §3.4: a book with no Inventory item gives no row (no Total row either),
// and the view shows the report's empty text. The env makes the Inventory item
// Widget, which has its row at 0, so the test deletes it (it has no stock
// move) and keeps a Service item: the book's only product is not Inventory.
func TestStockStatusEmpty(t *testing.T) {
	b := newSSBook(t)
	widget, err := b.app.FindFirstRecordByData("books_products", "name", "Widget")
	if err != nil {
		t.Fatalf("find the env's Widget: %v", err)
	}
	if err := b.app.Delete(widget); err != nil {
		t.Fatalf("delete the env's Widget: %v", err)
	}
	mkService(t, b.app, "Setup", b.revenue)
	if n, err := b.app.CountRecords("books_products", dbx.HashExp{"type": "inventory"}); err != nil || n != 0 {
		t.Fatalf("the book has %d Inventory items (err %v), want none", n, err)
	}
	res := b.run(t, nil)
	if len(res.Rows) != 0 {
		t.Errorf("a book with no Inventory item: rows %q, want none", bsLabels(res))
	}
	spec, _, err := reports.Load(stockStatusReport().Spec)
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	if want := readSSSpecFile(t).EmptyText; spec.EmptyText != want || want != "No inventory items to show" {
		t.Errorf("emptyText = %q, want %q", spec.EmptyText, "No inventory items to show")
	}
}

// Spec §3.1: a read-only Books reader runs it and sees the rows; a user with
// Books level none sees none. The run is live: it follows the collections its
// rows read.
func TestStockStatusReaderRunsItLive(t *testing.T) {
	b := newSSBook(t)
	b.shape(t)
	res := b.run(t, nil)
	if len(ssDetails(res)) == 0 {
		t.Errorf("the Books reader sees no row")
	}
	if res.Manual {
		t.Errorf("the run is manual, want a live run")
	}
	for _, topic := range []string{"collection/books_bin_stock", "collection/books_bins", "collection/books_products", "collection/books_vendors"} {
		if !slices.Contains(res.Topics, topic) {
			t.Errorf("topics %v, want %s", res.Topics, topic)
		}
	}
	none, err := ssRunErr(t, b.app, b.users.none, nil, reports.Options{})
	if err != nil {
		t.Fatalf("the run of a user with Books level none was refused (%v); core runs it with the rule's rows", err)
	}
	if len(none.Rows) != 0 {
		t.Errorf("a user with Books level none sees rows %q", bsLabels(none))
	}
}

// Register ships Stock Status; core creates it unpublished, and Books shares
// it with every Books reader. Stock by Bin Location is not shipped any more.
func TestStockStatusShippedShared(t *testing.T) {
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
	row, err := app.FindFirstRecordByFilter("reports", "shipped_key = {:k}", dbx.Params{"k": ssKey})
	if err != nil {
		t.Fatalf("no reports row with shipped_key %s: %v", ssKey, err)
	}
	if row.GetBool("published") {
		t.Errorf("published = true, want unpublished")
	}
	if row.GetString("title") != "Stock Status" || row.GetString("source") != "books.bin_stock" {
		t.Errorf("row = %v", row.PublicExport())
	}
	if _, err := app.FindFirstRecordByFilter("reports", "shipped_key = {:k}", dbx.Params{"k": "books.stock_by_bin"}); err == nil {
		t.Errorf("books.stock_by_bin is still shipped; Stock Status replaces it")
	}
	if err := reconcileBooksReportShares(app); err != nil {
		t.Fatalf("reconcileBooksReportShares: %v", err)
	}
	requireViewer(t, app, row, reader, "a guest with Books readonly access")
	requireNoShare(t, app, row, outsider, "a guest without Books access")
}
