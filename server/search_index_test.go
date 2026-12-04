package books

import (
	"strings"
	"testing"

	"ganigeorgiev.com/pocketbase/pocketbase"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/dbx"

	"tinycld.org/core/fts"
)

// newSearchEnv is newLedgerEnv with the search index kept in step. The sync
// hooks are bound before the env's accounts are saved, so those are indexed too.
func newSearchEnv(t *testing.T) *ledgerEnv {
	t.Helper()
	app := newBooksApp(t)
	registerLedger(app)
	registerSearchIndex(&pocketbase.PocketBase{App: app})
	return ledgerEnvOn(t, app)
}

// indexed lists, in id order, the record ids an index holds for a term.
func indexed(t testing.TB, app core.App, index, term string) string {
	t.Helper()
	var ids []string
	if err := app.DB().NewQuery("SELECT record_id FROM " + index + " WHERE " + index + " MATCH {:m} ORDER BY record_id").
		Bind(dbx.Params{"m": fts.SanitizeQuery(term)}).Column(&ids); err != nil {
		t.Fatalf("read %s for %q: %v", index, term, err)
	}
	return strings.Join(ids, ",")
}

func setField(t testing.TB, app core.App, r *core.Record, field, value string) {
	t.Helper()
	fresh := reload(t, app, r.Collection().Name, r.Id)
	fresh.Set(field, value)
	if err := app.Save(fresh); err != nil {
		t.Fatalf("set %s of %s: %v", field, r.Id, err)
	}
}

// The migration's tables and the Go configs name the same columns: a column
// the sync writes but the table lacks would fail every insert, silently.
func TestSearchIndex_TablesHoldTheConfiguredColumns(t *testing.T) {
	app := newBooksApp(t)
	for _, cfg := range searchIndexes {
		cols := []string{"record_id"}
		for _, c := range cfg.Columns {
			cols = append(cols, c.FTS)
		}
		var rows int
		if err := app.DB().NewQuery("SELECT COUNT(*) FROM (SELECT " + strings.Join(cols, ", ") + " FROM " + cfg.Table + ")").Row(&rows); err != nil {
			t.Errorf("%s: %v", cfg.Table, err)
		}
		if _, err := app.FindCollectionByNameOrId(cfg.Collection); err != nil {
			t.Errorf("%s indexes %s: %v", cfg.Table, cfg.Collection, err)
		}
	}
	if len(searchIndexes) != 20 {
		t.Fatalf("%d indexes, want one per search source (20)", len(searchIndexes))
	}
	// Inventory-adjust spec §3.5: an adjustment matches its number and its memo.
	adjustmentCols := 0
	for _, cfg := range searchIndexes {
		if cfg.Table != "fts_books_inventory_adjustments" {
			continue
		}
		adjustmentCols++
		var cols []string
		for _, c := range cfg.Columns {
			cols = append(cols, c.FTS+"="+c.Field)
		}
		if got := strings.Join(cols, ","); got != "number=number,memo=memo" {
			t.Errorf("fts_books_inventory_adjustments columns %s, want number, memo", got)
		}
	}
	if adjustmentCols != 1 {
		t.Errorf("fts_books_inventory_adjustments is configured %d times, want once", adjustmentCols)
	}
	if purchaseOrdersIndex != "fts_books_purchase_orders" {
		t.Errorf("purchaseOrdersIndex = %q, want fts_books_purchase_orders", purchaseOrdersIndex)
	}
	for _, cfg := range searchIndexes {
		if cfg.Table != purchaseOrdersIndex {
			continue
		}
		var cols []string
		for _, c := range cfg.Columns {
			cols = append(cols, c.FTS+"="+c.Field)
		}
		if got := strings.Join(cols, ","); got != "number=number,memo=memo,message=message" {
			t.Errorf("fts_books_purchase_orders columns %s, want number, memo, message", got)
		}
	}
	for _, cfg := range searchIndexes {
		if cfg.Table != "fts_books_deposits" {
			continue
		}
		var cols []string
		for _, c := range cfg.Columns {
			cols = append(cols, c.FTS+"="+c.Field)
		}
		if got := strings.Join(cols, ","); got != "number=number,memo=memo" {
			t.Errorf("fts_books_deposits columns %s, want number, memo", got)
		}
	}
	if writeOffsIndex != "fts_books_write_offs" {
		t.Errorf("writeOffsIndex = %q, want fts_books_write_offs", writeOffsIndex)
	}
	refundCols := 0
	for _, cfg := range searchIndexes {
		if cfg.Table != "fts_books_refund_receipts" {
			continue
		}
		refundCols++
		var cols []string
		for _, c := range cfg.Columns {
			cols = append(cols, c.FTS+"="+c.Field)
		}
		if got := strings.Join(cols, ","); got != "number=number,reference_no=reference_no,memo=memo,message=message" {
			t.Errorf("fts_books_refund_receipts columns %s, want number, reference_no, memo, message", got)
		}
	}
	if refundCols != 1 {
		t.Errorf("fts_books_refund_receipts is configured %d times, want once", refundCols)
	}
	if vendorCreditsIndex != "fts_books_vendor_credits" {
		t.Errorf("vendorCreditsIndex = %q, want fts_books_vendor_credits", vendorCreditsIndex)
	}
	if vendorRefundsIndex != "fts_books_vendor_refunds" {
		t.Errorf("vendorRefundsIndex = %q, want fts_books_vendor_refunds", vendorRefundsIndex)
	}
	for table, collection := range map[string]string{
		"fts_books_expenses":              "books_expenses",
		"fts_books_payments":              "books_payments",
		"fts_books_bill_payments":         "books_bill_payments",
		"fts_books_credit_memos":          "books_credit_memos",
		"fts_books_refund_receipts":       "books_refund_receipts",
		"fts_books_vendor_credits":        "books_vendor_credits",
		"fts_books_vendor_refunds":        "books_vendor_refunds",
		"fts_books_write_offs":            "books_write_offs",
		"fts_books_deposits":              "books_deposits",
		"fts_books_purchase_orders":       "books_purchase_orders",
		"fts_books_inventory_adjustments": "books_inventory_adjustments",
	} {
		var indexed []string
		for _, cfg := range searchIndexes {
			if cfg.Table == table {
				indexed = append(indexed, cfg.Collection)
			}
		}
		if len(indexed) != 1 || indexed[0] != collection {
			t.Errorf("%s indexes %v, want %s once", table, indexed, collection)
		}
	}
}

// A record is found by its text from its first save, by its new text after a
// rename (never by the old), and no longer after a delete.
func TestSearchIndex_FollowsCreateRenameAndDelete(t *testing.T) {
	env := newSearchEnv(t)
	income := mkIncomeAccount(t, env.app)
	kinds := []struct {
		index, field string
		record       *core.Record
	}{
		{customersIndex, "display_name", mkCustomer(t, env.app, "Quillon Studio", "")},
		{vendorsIndex, "display_name", mkVendor(t, env.app, "Quillon Freight")},
		{productsIndex, "name", mkService(t, env.app, "Quillon Review", income)},
	}
	for _, k := range kinds {
		if got := indexed(t, env.app, k.index, "quillon"); got != k.record.Id {
			t.Fatalf("%s: quillon found %q, want %s", k.index, got, k.record.Id)
		}
		setField(t, env.app, k.record, k.field, "Tamsin")
		if got := indexed(t, env.app, k.index, "quillon"); got != "" {
			t.Fatalf("%s: the old name still finds %q", k.index, got)
		}
		if got := indexed(t, env.app, k.index, "tamsin"); got != k.record.Id {
			t.Fatalf("%s: tamsin found %q, want %s", k.index, got, k.record.Id)
		}
		if err := env.app.Delete(reload(t, env.app, k.record.Collection().Name, k.record.Id)); err != nil {
			t.Fatalf("delete %s: %v", k.record.Id, err)
		}
		if got := indexed(t, env.app, k.index, "tamsin"); got != "" {
			t.Fatalf("%s: a deleted record is still found: %q", k.index, got)
		}
	}

	account := mkAccount(t, env.app, "Quillon Reserve", "bank", "checking")
	if got := indexed(t, env.app, accountsIndex, "quillon"); got != account.Id {
		t.Fatalf("accounts: quillon found %q", got)
	}
	setField(t, env.app, account, "name", "Tamsin Reserve")
	if indexed(t, env.app, accountsIndex, "quillon") != "" || indexed(t, env.app, accountsIndex, "tamsin") != account.Id {
		t.Fatal("accounts: the index did not follow the rename")
	}

	// A draft is found by its memo; posting gives it a number, found too.
	draft := env.sale(t, "2026-05-01", 100)
	setField(t, env.app, draft, "memo", "Quillon deposit")
	if got := indexed(t, env.app, entriesIndex, "quillon"); got != draft.Id {
		t.Fatalf("entries: quillon found %q", got)
	}
	posted := mustPost(t, env.app, draft.Id, "")
	if got := indexed(t, env.app, entriesIndex, posted.GetString("number")); got != draft.Id {
		t.Fatalf("entries: number %q found %q", posted.GetString("number"), got)
	}
}
