package books

import (
	"testing"

	"ganigeorgiev.com/pocketbase/pocketbase/core"

	"tinycld.org/core/reports"
)

// The bin report sources (inventory-adjust spec §4 Server): books.bins and
// books.bin_stock, which Stock Status reads (report_stock_status_test.go), and
// the small bin stock book the inventory report tests share. The stock is
// written through the app (opening stock, transfers, a sale), so every bin
// stock writer runs.

// sbbBook is the bin stock env (two bins, Aisle 3 and Front counter) with
// Books' report sources registered, and the items of the small book.
type sbbBook struct {
	*binStockEnv
	anchor, cable, bubble, clamps, drill, epoxy *core.Record
}

func newSBBEnv(t *testing.T) *sbbBook {
	t.Helper()
	e := newBinStockEnv(t)
	registerBooksSources(t)
	return &sbbBook{binStockEnv: e}
}

// sbbItem saves an Inventory item with opening stock of qty on 2026-07-01 in
// its default bin bin ("" for No bin).
func (b *sbbBook) sbbItem(t *testing.T, name, code, bin string, qty float64, reorder float64) *core.Record {
	t.Helper()
	r, err := newProduct(b.app, map[string]any{
		"type": "inventory", "name": name, "code": code, "income_account": b.revenue.Id, "cost": 500,
		"opening_quantity": qty, "opening_value": int64(qty * 400), "opening_date": "2026-07-01",
		"default_bin": bin, "reorder_point": reorder,
	})
	if err != nil {
		t.Fatalf("save %s with opening stock: %v", name, err)
	}
	return r
}

// shape is the small book:
//   - Anchor bolts (ZZ-ANCHOR, reorder point 8): 10 in Aisle 3, 4 moved to
//     Front counter. An item in two bins.
//   - Cable ties (AA-CABLE): 7 in Aisle 3.
//   - Bubble wrap (BUB-1): 5 with no default bin, so in No bin.
//   - Clamps (CLAMP-1): 3 in Aisle 3, all moved to Front counter: its Aisle 3
//     row stays with quantity 0.
//   - Drill bits (DRILL-1): 2 in Aisle 3, then inactive. An inactive item with
//     stock.
//   - Epoxy (EPOXY-1): 2 in Aisle 3; its default bin made Front counter and 2
//     sold, so Aisle 3 holds 2, Front counter -2 and it has none on hand; then
//     inactive. An inactive item without stock, whose bin rows are not 0.
//   - Front counter is then made inactive. An inactive bin with stock.
func (b *sbbBook) shape(t *testing.T) {
	t.Helper()
	b.anchor = b.sbbItem(t, "Anchor bolts", "ZZ-ANCHOR", b.aisle.Id, 10, 8)
	b.transfer(t, b.anchor, b.aisle.Id, b.counter.Id, 4)
	b.cable = b.sbbItem(t, "Cable ties", "AA-CABLE", b.aisle.Id, 7, 0)
	b.bubble = b.sbbItem(t, "Bubble wrap", "BUB-1", "", 5, 0)
	b.clamps = b.sbbItem(t, "Clamps", "CLAMP-1", b.aisle.Id, 3, 0)
	b.transfer(t, b.clamps, b.aisle.Id, b.counter.Id, 3)
	b.drill = b.sbbItem(t, "Drill bits", "DRILL-1", b.aisle.Id, 2, 0)
	makeProductInactive(t, b.app, b.drill)
	b.epoxy = b.sbbItem(t, "Epoxy", "EPOXY-1", b.aisle.Id, 2, 0)
	setDefaultBin(t, b.app, b.epoxy, b.counter.Id)
	b.sell(t, b.epoxy, "2026-07-02", 2)
	makeProductInactive(t, b.app, b.epoxy)
	if err := setFields(t, b.app, "books_bins", b.counter.Id, map[string]any{"inactive": true}); err != nil {
		t.Fatalf("make Front counter inactive: %v", err)
	}

	// The book the cases read: each row the shape says, as the bin stock writers
	// left it.
	requireSameBinStock(t, binStockOf(t, b.app, b.clamps.Id), map[string]float64{b.aisle.Id: 0, b.counter.Id: 3}, "the clamps")
	requireSameBinStock(t, binStockOf(t, b.app, b.epoxy.Id), map[string]float64{b.aisle.Id: 2, b.counter.Id: -2}, "the epoxy")
	requireSameBinStock(t, binStockOf(t, b.app, b.bubble.Id), map[string]float64{"": 5}, "the bubble wrap")
	if got := reload(t, b.app, "books_products", b.epoxy.Id).GetFloat("quantity_on_hand"); got != 0 {
		t.Fatalf("the epoxy has %v on hand, want 0", got)
	}
}

// Spec §4 Server: the two new sources pass core's check, and each link reads a
// relation field of its collection (core relationCheck), the optional bin
// link of books.bin_stock too.
func TestReportSources_BinSourcesLinkRelations(t *testing.T) {
	app := newBooksApp(t)
	registerBooksSources(t)
	if err := reports.CheckSources(app); err != nil {
		t.Fatalf("CheckSources: %v", err)
	}
	refused := reports.Refused(app)
	sources := map[string]reports.Source{}
	for _, s := range reports.Sources(app) {
		sources[s.Key] = s
	}
	for key, want := range map[string]struct {
		collection string
		links      map[string]string
	}{
		"books.bin_stock":   {"books_bin_stock", map[string]string{"product": "books.products", "bin": "books.bins"}},
		"books.bins":        {"books_bins", map[string]string{}},
		"books.products":    {"books_products", map[string]string{"default_bin": "books.bins"}},
		"books.stock_moves": {"books_stock_moves", map[string]string{"bin": "books.bins"}},
	} {
		if reason, bad := refused[key]; bad {
			t.Errorf("source %s refused: %s", key, reason)
		}
		src, ok := sources[key]
		if !ok {
			t.Errorf("source %s is not registered and accepted", key)
			continue
		}
		if src.Collection != want.collection {
			t.Errorf("%s reads %q, want %s", key, src.Collection, want.collection)
		}
		col, err := app.FindCollectionByNameOrId(src.Collection)
		if err != nil {
			t.Fatalf("source %s reads collection %q: %v", key, src.Collection, err)
		}
		byKey := map[string]reports.Link{}
		for _, l := range src.Links {
			byKey[l.Key] = l
		}
		for name, target := range want.links {
			l, ok := byKey[name]
			if !ok {
				t.Errorf("source %s has no link %s", key, name)
				continue
			}
			if l.Target != target {
				t.Errorf("link %s of %s targets %s, want %s", name, key, l.Target, target)
			}
			if _, isRelation := col.Fields.GetByName(l.Field).(*core.RelationField); !isRelation {
				t.Errorf("link %s of %s reads %s.%s, which is not a relation field", name, key, src.Collection, l.Field)
			}
		}
	}
}
