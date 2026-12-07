package books

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"testing"

	"ganigeorgiev.com/pocketbase/pocketbase"
	"ganigeorgiev.com/pocketbase/pocketbase/core"

	"tinycld.org/core/search"
)

func setMemo(t testing.TB, env *ledgerEnv, entryID, memo string) {
	t.Helper()
	e := reload(t, env.app, "books_journal_entries", entryID)
	e.Set("memo", memo)
	if err := env.app.Save(e); err != nil {
		t.Fatal(err)
	}
}

func rowIDs(rows []search.Row) string {
	ids := make([]string, len(rows))
	for i, r := range rows {
		ids[i] = r.ID
	}
	return strings.Join(ids, ",")
}

func TestSearch_FindsAccountsAndEntries(t *testing.T) {
	env := newSearchEnv(t)
	acct := mkAccount(t, env.app, "Office Supplies", "expense", "office_general")
	draft := env.sale(t, "2026-05-01", 100)
	setMemo(t, env, draft.Id, "Office party deposit")
	res, err := searchBooks(env.app, env.users.readOnly.Id, search.Query{Include: []string{"office"}, Limit: 10})
	if err != nil {
		t.Fatal(err)
	}
	if res.Total != 2 || rowIDs(res.Rows) != "account:"+acct.Id+",entry:"+draft.Id {
		t.Fatalf("rows %s total %d", rowIDs(res.Rows), res.Total)
	}
	if res.Rows[0].Subtitle != "Expense" || res.Rows[1].Title != "Draft journal entry" || res.Rows[1].Meta != "2026-05-01" {
		t.Fatalf("row shapes: %+v", res.Rows)
	}
}

func mkSearchCustomer(t testing.TB, env *ledgerEnv, fields map[string]any) *core.Record {
	t.Helper()
	r, err := newCustomer(env.app, fields)
	if err != nil {
		t.Fatalf("save customer %v: %v", fields, err)
	}
	return r
}

func customerRows(rows []search.Row) []search.Row {
	var out []search.Row
	for _, r := range rows {
		if strings.HasPrefix(r.ID, "customer:") {
			out = append(out, r)
		}
	}
	return out
}

func TestSearch_FindsCustomers(t *testing.T) {
	env := newSearchEnv(t)
	withCompany := mkSearchCustomer(t, env, map[string]any{
		"display_name": "Zephyr Studio", "company": "Quillworks Ltd", "email": "Mira@Kestrel.example",
		"phone": "555-0199", "notes": "Prefers orchid invoices",
	})
	emailOnly := mkSearchCustomer(t, env, map[string]any{
		"display_name": "Basalt Goods", "email": "orders@Marrowfen.example",
	})
	find := func(term string) []search.Row {
		t.Helper()
		res, err := searchBooks(env.app, env.users.readOnly.Id, search.Query{Include: []string{term}, Limit: 10})
		if err != nil {
			t.Fatal(err)
		}
		return customerRows(res.Rows)
	}
	for _, term := range []string{"ZEPHYR", "quillWORKS", "kestrel"} {
		rows := find(term)
		if rowIDs(rows) != "customer:"+withCompany.Id {
			t.Fatalf("%q found customers %q, want customer:%s", term, rowIDs(rows), withCompany.Id)
		}
		r := rows[0]
		if r.Title != "Zephyr Studio" || r.Subtitle != "Quillworks Ltd" || r.Meta != "Customer" {
			t.Fatalf("%q row title %q subtitle %q meta %q", term, r.Title, r.Subtitle, r.Meta)
		}
		if r.Fields["kind"] != "customer" || r.Fields["inactive"] != false {
			t.Fatalf("%q row fields %v", term, r.Fields)
		}
	}
	rows := find("marrowfen")
	if rowIDs(rows) != "customer:"+emailOnly.Id {
		t.Fatalf("email term found customers %q, want customer:%s", rowIDs(rows), emailOnly.Id)
	}
	if rows[0].Title != "Basalt Goods" || rows[0].Subtitle != "orders@Marrowfen.example" || rows[0].Meta != "Customer" {
		t.Fatalf("company-less row title %q subtitle %q meta %q", rows[0].Title, rows[0].Subtitle, rows[0].Meta)
	}
	for _, term := range []string{"0199", "orchid"} {
		if rows := find(term); len(rows) != 0 {
			t.Fatalf("phone or notes term %q found customers %s", term, rowIDs(rows))
		}
	}
}

// Two of each kind match "nimbus"; the first page takes one of each kind in
// turn, so no kind starves the others.
func TestSearch_InterleavesAllThreeKinds(t *testing.T) {
	env := newSearchEnv(t)
	acctA := mkAccount(t, env.app, "Nimbus Alpha Fund", "bank", "checking")
	acctB := mkAccount(t, env.app, "Nimbus Beta Fund", "bank", "checking")
	newer := env.sale(t, "2026-05-02", 100)
	setMemo(t, env, newer.Id, "Nimbus deposit two")
	older := env.sale(t, "2026-05-01", 100)
	setMemo(t, env, older.Id, "Nimbus deposit one")
	custA := mkCustomer(t, env.app, "Nimbus Analytics", "")
	custB := mkCustomer(t, env.app, "Nimbus Bakery", "")
	res, err := searchBooks(env.app, env.users.readOnly.Id, search.Query{Include: []string{"nimbus"}, Limit: 10})
	if err != nil {
		t.Fatal(err)
	}
	want := strings.Join([]string{
		"account:" + acctA.Id, "entry:" + newer.Id, "customer:" + custA.Id,
		"account:" + acctB.Id, "entry:" + older.Id, "customer:" + custB.Id,
	}, ",")
	if rowIDs(res.Rows) != want || res.Total != 6 {
		t.Fatalf("rows %s total %d, want %s total 6", rowIDs(res.Rows), res.Total, want)
	}
}

func mkSearchVendor(t testing.TB, env *ledgerEnv, fields map[string]any) *core.Record {
	t.Helper()
	r, err := newVendor(env.app, fields)
	if err != nil {
		t.Fatalf("save vendor %v: %v", fields, err)
	}
	return r
}

func vendorRows(rows []search.Row) []search.Row {
	var out []search.Row
	for _, r := range rows {
		if strings.HasPrefix(r.ID, "vendor:") {
			out = append(out, r)
		}
	}
	return out
}

func TestSearch_FindsVendors(t *testing.T) {
	env := newSearchEnv(t)
	withCompany := mkSearchVendor(t, env, map[string]any{
		"display_name": "Tamarind Paper", "company": "Halcyon Mills Ltd", "email": "Billing@Corvid.example",
		"phone": "555-0177", "account_number": "ACCT-88412", "notes": "Ships in saffron crates",
	})
	emailOnly := mkSearchVendor(t, env, map[string]any{
		"display_name": "Granite Freight", "email": "dispatch@Wrenfold.example",
	})
	dormant := mkSearchVendor(t, env, map[string]any{"display_name": "Obsidian Courier", "inactive": true})
	find := func(term string) []search.Row {
		t.Helper()
		res, err := searchBooks(env.app, env.users.readOnly.Id, search.Query{Include: []string{term}, Limit: 10})
		if err != nil {
			t.Fatal(err)
		}
		return vendorRows(res.Rows)
	}
	for _, term := range []string{"TAMARIND", "halcyON", "corvid"} {
		rows := find(term)
		if rowIDs(rows) != "vendor:"+withCompany.Id {
			t.Fatalf("%q found vendors %q, want vendor:%s", term, rowIDs(rows), withCompany.Id)
		}
		r := rows[0]
		if r.Title != "Tamarind Paper" || r.Subtitle != "Halcyon Mills Ltd" || r.Meta != "Vendor" {
			t.Fatalf("%q row title %q subtitle %q meta %q", term, r.Title, r.Subtitle, r.Meta)
		}
		if r.Fields["kind"] != "vendor" || r.Fields["inactive"] != false {
			t.Fatalf("%q row fields %v", term, r.Fields)
		}
	}
	rows := find("wrenfold")
	if rowIDs(rows) != "vendor:"+emailOnly.Id {
		t.Fatalf("email term found vendors %q, want vendor:%s", rowIDs(rows), emailOnly.Id)
	}
	if rows[0].Title != "Granite Freight" || rows[0].Subtitle != "dispatch@Wrenfold.example" || rows[0].Meta != "Vendor" {
		t.Fatalf("company-less row title %q subtitle %q meta %q", rows[0].Title, rows[0].Subtitle, rows[0].Meta)
	}
	for _, term := range []string{"0177", "88412", "saffron"} {
		if rows := find(term); len(rows) != 0 {
			t.Fatalf("phone, account number or notes term %q found vendors %s", term, rowIDs(rows))
		}
	}
	rows = find("obsidian")
	if rowIDs(rows) != "vendor:"+dormant.Id {
		t.Fatalf("obsidian found vendors %q, want vendor:%s", rowIDs(rows), dormant.Id)
	}
	if rows[0].Fields["kind"] != "vendor" || rows[0].Fields["inactive"] != true {
		t.Fatalf("inactive vendor row fields %v", rows[0].Fields)
	}
}

// A vendor is found by the name on its W-9 (its legal name), never by its tax
// ID, and the hit shows neither. Customers keep their own three columns.
func TestSearch_FindsVendorsByLegalName(t *testing.T) {
	env := newSearchEnv(t)
	okafor := mkSearchVendor(t, env, map[string]any{
		"display_name": "Okafor Design", "company": "", "email": "billing@okafor.example",
		"legal_name": "Jamal A. Okafor", "tax_id_type": "ssn", "tax_id": "987-65-4321",
	})
	importer := mkSearchCustomer(t, env, map[string]any{
		"display_name": "Harbor Trading", "company": "Jamal Imports",
	})
	find := func(term string) search.Result {
		t.Helper()
		res, err := searchBooks(env.app, env.users.readOnly.Id, search.Query{Include: []string{term}, Limit: 10})
		if err != nil {
			t.Fatalf("%q: %v", term, err)
		}
		return res
	}
	for _, term := range []string{"Jamal", "jamal a."} {
		rows := vendorRows(find(term).Rows)
		if rowIDs(rows) != "vendor:"+okafor.Id {
			t.Fatalf("%q found vendors %q, want vendor:%s", term, rowIDs(rows), okafor.Id)
		}
		r := rows[0]
		if r.Title != "Okafor Design" || r.Subtitle != "billing@okafor.example" || r.Meta != "Vendor" {
			t.Fatalf("%q row title %q subtitle %q meta %q", term, r.Title, r.Subtitle, r.Meta)
		}
		if len(r.Fields) != 3 || r.Fields["kind"] != "vendor" || r.Fields["inactive"] != false || r.Fields["book"] != "main" {
			t.Fatalf("%q row fields %v, want only kind, inactive and book", term, r.Fields)
		}
		if _, ok := r.Fields["tax_id"]; ok {
			t.Fatalf("%q row fields show the tax ID: %v", term, r.Fields)
		}
		if _, ok := r.Fields["legal_name"]; ok {
			t.Fatalf("%q row fields show the legal name: %v", term, r.Fields)
		}
	}
	for _, term := range []string{"987-65", "4321", "987654321"} {
		if rows := vendorRows(find(term).Rows); len(rows) != 0 {
			t.Fatalf("tax ID term %q found vendors %s", term, rowIDs(rows))
		}
	}
	if rows := customerRows(find("Jamal").Rows); rowIDs(rows) != "customer:"+importer.Id {
		t.Fatalf("Jamal found customers %q, want customer:%s", rowIDs(rows), importer.Id)
	}
	if rows := customerRows(find("jamal a.").Rows); len(rows) != 0 {
		t.Fatalf("a term only in a vendor's legal name found customers %s", rowIDs(rows))
	}
}

// Two of each kind match "quokka"; the first page takes one of each kind in
// turn, vendors after customers, so no kind starves the others.
func TestSearch_InterleavesAllFourKinds(t *testing.T) {
	env := newSearchEnv(t)
	acctA := mkAccount(t, env.app, "Quokka Alpha Fund", "bank", "checking")
	acctB := mkAccount(t, env.app, "Quokka Beta Fund", "bank", "checking")
	newer := env.sale(t, "2026-05-02", 100)
	setMemo(t, env, newer.Id, "Quokka deposit two")
	older := env.sale(t, "2026-05-01", 100)
	setMemo(t, env, older.Id, "Quokka deposit one")
	custA := mkCustomer(t, env.app, "Quokka Analytics", "")
	custB := mkCustomer(t, env.app, "Quokka Bakery", "")
	vendA := mkVendor(t, env.app, "Quokka Cartage")
	vendB := mkVendor(t, env.app, "Quokka Dairy")
	res, err := searchBooks(env.app, env.users.readOnly.Id, search.Query{Include: []string{"quokka"}, Limit: 10})
	if err != nil {
		t.Fatal(err)
	}
	want := strings.Join([]string{
		"account:" + acctA.Id, "entry:" + newer.Id, "customer:" + custA.Id, "vendor:" + vendA.Id,
		"account:" + acctB.Id, "entry:" + older.Id, "customer:" + custB.Id, "vendor:" + vendB.Id,
	}, ",")
	if rowIDs(res.Rows) != want || res.Total != 8 {
		t.Fatalf("rows %s total %d, want %s total 8", rowIDs(res.Rows), res.Total, want)
	}
}

func mkSearchProduct(t testing.TB, env *ledgerEnv, fields map[string]any) *core.Record {
	t.Helper()
	r, err := newProduct(env.app, fields)
	if err != nil {
		t.Fatalf("save product %v: %v", fields, err)
	}
	return r
}

func productRows(rows []search.Row) []search.Row {
	var out []search.Row
	for _, r := range rows {
		if strings.HasPrefix(r.ID, "product:") {
			out = append(out, r)
		}
	}
	return out
}

func TestSearch_FindsProducts(t *testing.T) {
	env := newSearchEnv(t)
	income := mkIncomeAccount(t, env.app)
	withSku := mkSearchProduct(t, env, map[string]any{
		"type": "service", "name": "Zircon Consulting", "vendor_part_no": "ZC-4471", "income_account": income.Id,
		"sales_description": "Quarterly tamarack review", "purchase_description": "Sourced from Wexford",
	})
	noSku := mkSearchProduct(t, env, map[string]any{
		"type": "non_inventory", "name": "Basalt Tiles", "income_account": income.Id,
	})
	dormant := mkService(t, env.app, "Obsidian Retainer", income)
	makeProductInactive(t, env.app, dormant)
	find := func(term string) []search.Row {
		t.Helper()
		res, err := searchBooks(env.app, env.users.readOnly.Id, search.Query{Include: []string{term}, Limit: 10})
		if err != nil {
			t.Fatal(err)
		}
		return productRows(res.Rows)
	}
	for _, term := range []string{"ZIRCON", "zc-4471", "TamaRACK"} {
		rows := find(term)
		if rowIDs(rows) != "product:"+withSku.Id {
			t.Fatalf("%q found products %q, want product:%s", term, rowIDs(rows), withSku.Id)
		}
		r := rows[0]
		if r.Title != "Zircon Consulting" || r.Subtitle != "ZC-4471" || r.Meta != "Product or service" {
			t.Fatalf("%q row title %q subtitle %q meta %q", term, r.Title, r.Subtitle, r.Meta)
		}
		if r.Fields["kind"] != "product" || r.Fields["inactive"] != false {
			t.Fatalf("%q row fields %v", term, r.Fields)
		}
	}
	rows := find("basalt")
	if rowIDs(rows) != "product:"+noSku.Id {
		t.Fatalf("basalt found products %q, want product:%s", rowIDs(rows), noSku.Id)
	}
	if rows[0].Title != "Basalt Tiles" || rows[0].Subtitle != "Non-inventory" || rows[0].Meta != "Product or service" {
		t.Fatalf("row with no vendor part number: title %q subtitle %q meta %q", rows[0].Title, rows[0].Subtitle, rows[0].Meta)
	}
	if rows := find("wexford"); len(rows) != 0 {
		t.Fatalf("purchase description term found products %s", rowIDs(rows))
	}
	rows = find("obsidian")
	if rowIDs(rows) != "product:"+dormant.Id {
		t.Fatalf("obsidian found products %q, want product:%s", rowIDs(rows), dormant.Id)
	}
	if rows[0].Fields["kind"] != "product" || rows[0].Fields["inactive"] != true {
		t.Fatalf("inactive product row fields %v", rows[0].Fields)
	}
}

// Two of each kind match "pangolin"; the first page takes one of each kind in
// turn, products after vendors, so no kind starves the others.
func TestSearch_InterleavesAllFiveKinds(t *testing.T) {
	env := newSearchEnv(t)
	acctA := mkAccount(t, env.app, "Pangolin Alpha Fund", "bank", "checking")
	acctB := mkAccount(t, env.app, "Pangolin Beta Fund", "bank", "checking")
	newer := env.sale(t, "2026-05-02", 100)
	setMemo(t, env, newer.Id, "Pangolin deposit two")
	older := env.sale(t, "2026-05-01", 100)
	setMemo(t, env, older.Id, "Pangolin deposit one")
	custA := mkCustomer(t, env.app, "Pangolin Analytics", "")
	custB := mkCustomer(t, env.app, "Pangolin Bakery", "")
	vendA := mkVendor(t, env.app, "Pangolin Cartage")
	vendB := mkVendor(t, env.app, "Pangolin Dairy")
	income := mkIncomeAccount(t, env.app)
	prodA := mkService(t, env.app, "Pangolin Editing", income)
	prodB := mkService(t, env.app, "Pangolin Framing", income)
	res, err := searchBooks(env.app, env.users.readOnly.Id, search.Query{Include: []string{"pangolin"}, Limit: 10})
	if err != nil {
		t.Fatal(err)
	}
	want := strings.Join([]string{
		"account:" + acctA.Id, "entry:" + newer.Id, "customer:" + custA.Id, "vendor:" + vendA.Id, "product:" + prodA.Id,
		"account:" + acctB.Id, "entry:" + older.Id, "customer:" + custB.Id, "vendor:" + vendB.Id, "product:" + prodB.Id,
	}, ",")
	if rowIDs(res.Rows) != want || res.Total != 10 {
		t.Fatalf("rows %s total %d, want %s total 10", rowIDs(res.Rows), res.Total, want)
	}
}

func TestSearch_NoAccessFindsNothing(t *testing.T) {
	env := newSearchEnv(t)
	mkSearchCustomer(t, env, map[string]any{
		"display_name": "Checking Partners", "company": "Checking Holdings", "email": "checking@example.com",
	})
	mkSearchVendor(t, env, map[string]any{
		"display_name": "Checking Supply", "company": "Checking Wholesale", "email": "checking@vendor.example",
	})
	mkSearchProduct(t, env, map[string]any{
		"type": "service", "name": "Checking Review", "vendor_part_no": "CHECKING-1",
		"sales_description": "Checking account review", "income_account": mkIncomeAccount(t, env.app).Id,
	})
	res, err := searchBooks(env.app, env.users.none.Id, search.Query{Include: []string{"checking"}, Limit: 10})
	if err != nil || len(res.Rows) != 0 || res.Total != 0 {
		t.Fatalf("none level saw %s (total %d), err %v", rowIDs(res.Rows), res.Total, err)
	}
	if rows := productRows(res.Rows); len(rows) != 0 {
		t.Fatalf("none level saw products %s", rowIDs(rows))
	}
}

// A term matches the start of a word: "100%" is the word 100, so it finds both
// accounts, and a term inside a word finds nothing. An excluded term drops
// every row it matches.
func TestSearch_MatchesWordStartsAndExcludes(t *testing.T) {
	env := newSearchEnv(t)
	club := mkAccount(t, env.app, "100% Club", "expense", "other_business_expenses")
	widgets := mkAccount(t, env.app, "1000 Widgets", "cost_of_goods_sold", "supplies_materials")
	find := func(include, exclude []string) search.Result {
		t.Helper()
		res, err := searchBooks(env.app, env.users.readOnly.Id, search.Query{Include: include, Exclude: exclude, Limit: 10})
		if err != nil {
			t.Fatalf("%v -%v: %v", include, exclude, err)
		}
		return res
	}
	if got, want := rowIDs(find([]string{"100%"}, nil).Rows), "account:"+club.Id+",account:"+widgets.Id; got != want {
		t.Fatalf("100%% matched %s, want %s", got, want)
	}
	if got := rowIDs(find([]string{"sulting"}, nil).Rows); got != "" {
		t.Fatalf("a term inside a word matched %s", got)
	}
	if got := rowIDs(find([]string{"income"}, []string{"consulting"}).Rows); got != "" {
		t.Fatalf("exclude kept %s", got)
	}
	if got := rowIDs(find([]string{"income"}, nil).Rows); got != "account:"+env.revenue.Id {
		t.Fatalf("without the exclude, income matched %s", got)
	}
}

// A term with no word in it leaves FTS5 nothing to match. Books finds nothing
// and does not fail: a failed source shows Books as failed in the palette.
func TestSearch_SymbolOnlyTermsFindNothing(t *testing.T) {
	env := newSearchEnv(t)
	for _, term := range []string{`"`, "*", "-", "()", "^", "%"} {
		res, err := searchBooks(env.app, env.users.readOnly.Id, search.Query{Include: []string{term}, Limit: 10})
		if err != nil || len(res.Rows) != 0 || res.Total != 0 {
			t.Fatalf("%q: rows %s total %d err %v", term, rowIDs(res.Rows), res.Total, err)
		}
	}
	res, err := searchBooks(env.app, env.users.readOnly.Id, search.Query{Include: []string{"rent"}, Exclude: []string{"*"}, Limit: 10})
	if err != nil || rowIDs(res.Rows) != "account:"+env.rent.Id {
		t.Fatalf("an excluded symbol changed the hits: rows %s err %v", rowIDs(res.Rows), err)
	}
}

func TestSearch_IgnoresCaseAndAccents(t *testing.T) {
	env := newSearchEnv(t)
	cafe := mkSearchCustomer(t, env, map[string]any{"display_name": "Café Olé"})
	for _, term := range []string{"cafe", "CAFÉ", "ole"} {
		res, err := searchBooks(env.app, env.users.readOnly.Id, search.Query{Include: []string{term}, Limit: 10})
		if err != nil {
			t.Fatal(err)
		}
		if got := rowIDs(customerRows(res.Rows)); got != "customer:"+cafe.Id {
			t.Fatalf("%q found customers %q, want customer:%s", term, got, cafe.Id)
		}
	}
}

// A renamed vendor is found by its new name only.
func TestSearch_FollowsARename(t *testing.T) {
	env := newSearchEnv(t)
	v := mkSearchVendor(t, env, map[string]any{"display_name": "Quillon Freight"})
	renamed := reload(t, env.app, "books_vendors", v.Id)
	renamed.Set("display_name", "Tamsin Freight")
	if err := env.app.Save(renamed); err != nil {
		t.Fatal(err)
	}
	old, err := searchBooks(env.app, env.users.readOnly.Id, search.Query{Include: []string{"quillon"}, Limit: 10})
	if err != nil {
		t.Fatal(err)
	}
	if len(vendorRows(old.Rows)) != 0 {
		t.Fatalf("the old name still finds %s", rowIDs(old.Rows))
	}
	res, err := searchBooks(env.app, env.users.readOnly.Id, search.Query{Include: []string{"tamsin"}, Limit: 10})
	if err != nil {
		t.Fatal(err)
	}
	if rows := vendorRows(res.Rows); rowIDs(rows) != "vendor:"+v.Id || rows[0].Title != "Tamsin Freight" {
		t.Fatalf("tamsin found %s", rowIDs(res.Rows))
	}
}

// The aggregator ends a source's context when its time is up; the source must
// not run its queries after that.
func TestSearch_StopsWhenTheContextEnded(t *testing.T) {
	env := newSearchEnv(t)
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	res, err := searchBooks(env.app, env.users.readOnly.Id, search.Query{Include: []string{"rent"}, Limit: 10, Ctx: ctx})
	if !errors.Is(err, context.Canceled) || len(res.Rows) != 0 {
		t.Fatalf("rows %s err %v, want context.Canceled", rowIDs(res.Rows), err)
	}
}

func TestSearch_HidesVoidReversals(t *testing.T) {
	env := newSearchEnv(t)
	sale := mustPost(t, env.app, env.sale(t, "2026-05-10", 100).Id, "")
	if err := setStatus(env.app, sale.Id, statusVoid, ""); err != nil {
		t.Fatal(err)
	}
	res, _ := searchBooks(env.app, env.users.readOnly.Id, search.Query{Include: []string{"1"}, Limit: 10})
	if rowIDs(res.Rows) != "entry:"+sale.Id || res.Rows[0].Title != "Journal entry 1 (void)" {
		t.Fatalf("rows %s %+v", rowIDs(res.Rows), res.Rows)
	}
}

// A transfer hit names its type and opens as a transfer; a journal entry hit is
// unchanged. A voided transfer's reversal is left out, as a journal entry's is.
func TestSearch_FindsTransfers(t *testing.T) {
	env := newSearchEnv(t)
	savings := mkAccount(t, env.app, "Savings", "bank", "savings")
	a := transferDraft(t, env.app, "2026-05-10", env.checking, savings, 100)
	setMemo(t, env, a.Id, "Monthly sweep A")
	mustPost(t, env.app, a.Id, env.users.bookkeeper.Id)
	b := transferDraft(t, env.app, "2026-05-11", env.checking, savings, 200)
	setMemo(t, env, b.Id, "Monthly sweep B")
	mustPost(t, env.app, b.Id, env.users.bookkeeper.Id)
	if err := setStatus(env.app, b.Id, statusVoid, env.users.bookkeeper.Id); err != nil {
		t.Fatalf("void transfer B: %v", err)
	}
	c := transferDraft(t, env.app, "2026-05-12", env.checking, savings, 300)
	setMemo(t, env, c.Id, "Monthly sweep C")
	d := env.sale(t, "2026-05-13", 400)
	setMemo(t, env, d.Id, "Monthly sweep D")

	res, err := searchBooks(env.app, env.users.readOnly.Id, search.Query{Include: []string{"sweep"}, Limit: 10})
	if err != nil {
		t.Fatal(err)
	}
	if len(res.Rows) != 4 || res.Total != 4 {
		t.Fatalf("rows %s total %d, want four rows", rowIDs(res.Rows), res.Total)
	}
	byID := map[string]search.Row{}
	for _, r := range res.Rows {
		byID[r.ID] = r
	}
	want := []struct{ id, kind, title string }{
		{"transfer:" + a.Id, "transfer", "Transfer TR-1"},
		{"transfer:" + b.Id, "transfer", "Transfer TR-2 (void)"},
		{"transfer:" + c.Id, "transfer", "Draft transfer"},
		{"entry:" + d.Id, "journal_entry", "Draft journal entry"},
	}
	for _, w := range want {
		r, ok := byID[w.id]
		if !ok {
			t.Errorf("no row %s in %s", w.id, rowIDs(res.Rows))
			continue
		}
		if r.Fields["kind"] != w.kind || r.Title != w.title {
			t.Errorf("row %s kind %v title %q, want %s %q", w.id, r.Fields["kind"], r.Title, w.kind, w.title)
		}
	}
}

// A query that matches many accounts still shows entries on its first page:
// accounts and entries take turns, so neither kind starves the other.
func TestSearch_AccountsDoNotCrowdOutEntries(t *testing.T) {
	env := newSearchEnv(t)
	var accounts []string
	for _, n := range []string{"101", "102", "103"} {
		a := saveRecord(t, env.app, "books_accounts", map[string]any{
			"name": "Account " + n, "number": n, "type": "expense", "detail_type": "office_general", "currency": "USD",
		})
		accounts = append(accounts, "account:"+a.Id)
	}
	draft := env.sale(t, "2026-05-01", 100)
	setMemo(t, env, draft.Id, "Invoice 1")
	res, err := searchBooks(env.app, env.users.readOnly.Id, search.Query{Include: []string{"1"}, Limit: 2})
	if err != nil {
		t.Fatal(err)
	}
	if want := accounts[0] + ",entry:" + draft.Id; rowIDs(res.Rows) != want || res.Total != 4 {
		t.Fatalf("rows %s total %d, want %s total 4", rowIDs(res.Rows), res.Total, want)
	}
	res, _ = searchBooks(env.app, env.users.readOnly.Id, search.Query{Include: []string{"1"}, Limit: 10, Offset: 2})
	if want := accounts[1] + "," + accounts[2]; rowIDs(res.Rows) != want {
		t.Fatalf("second page %s, want %s", rowIDs(res.Rows), want)
	}
}

func TestSearch_LimitOffsetAndTheDefaultLimit(t *testing.T) {
	env := newSearchEnv(t)
	var ids []string
	for i := range defaultSearchLimit + 5 {
		a := mkAccount(t, env.app, fmt.Sprintf("Fund %02d", i), "bank", "checking")
		ids = append(ids, "account:"+a.Id)
	}
	// Customers in the data that the term does not match leave the pages
	// unchanged; "fund" is only in a notes field, which search does not read.
	mkSearchCustomer(t, env, map[string]any{"display_name": "Harbor Goods", "notes": "Fund raiser every May"})
	mkSearchCustomer(t, env, map[string]any{"display_name": "Lantern Co", "company": "Lantern Holdings"})
	query := func(limit, offset int) search.Result {
		t.Helper()
		res, err := searchBooks(env.app, env.users.readOnly.Id, search.Query{Include: []string{"fund"}, Limit: limit, Offset: offset})
		if err != nil {
			t.Fatal(err)
		}
		return res
	}
	if res := query(0, 0); rowIDs(res.Rows) != strings.Join(ids[:defaultSearchLimit], ",") || res.Total != len(ids) {
		t.Fatalf("default limit: %d rows, total %d", len(res.Rows), res.Total)
	}
	if res := query(5, 3); rowIDs(res.Rows) != strings.Join(ids[3:8], ",") {
		t.Fatalf("limit 5 offset 3: %s", rowIDs(res.Rows))
	}
	if res := query(5, len(ids)); len(res.Rows) != 0 {
		t.Fatalf("offset past the end: %s", rowIDs(res.Rows))
	}
	// The aggregator clamps a negative offset; a source called directly
	// must not panic on one either.
	if res := query(5, -3); rowIDs(res.Rows) != strings.Join(ids[:5], ",") {
		t.Fatalf("negative offset: %s", rowIDs(res.Rows))
	}
}

// Two sub-customers share the name "Phase 1" under different parents; the
// hit title names the parent, as customerLabel does, so they are told apart.
func TestSearch_SubCustomerTitleNamesItsParent(t *testing.T) {
	env := newSearchEnv(t)
	alder := mkSearchCustomer(t, env, map[string]any{"display_name": "Alder Farms"})
	birch := mkSearchCustomer(t, env, map[string]any{"display_name": "Birch Mills"})
	alderPhase := mkSearchCustomer(t, env, map[string]any{
		"display_name": "Phase 1", "parent": alder.Id, "email": "p1@north.example",
	})
	birchPhase := mkSearchCustomer(t, env, map[string]any{
		"display_name": "Phase 1", "parent": birch.Id, "email": "p1@south.example",
	})
	find := func(term string) map[string]search.Row {
		t.Helper()
		res, err := searchBooks(env.app, env.users.readOnly.Id, search.Query{Include: []string{term}, Limit: 10})
		if err != nil {
			t.Fatal(err)
		}
		byID := map[string]search.Row{}
		for _, r := range customerRows(res.Rows) {
			byID[r.ID] = r
		}
		return byID
	}
	rows := find("phase")
	if len(rows) != 2 {
		t.Fatalf("phase found %d customer rows, want 2: %v", len(rows), rows)
	}
	if got := rows["customer:"+alderPhase.Id].Title; got != "Alder Farms : Phase 1" {
		t.Fatalf("Alder sub-customer title %q, want %q", got, "Alder Farms : Phase 1")
	}
	if got := rows["customer:"+birchPhase.Id].Title; got != "Birch Mills : Phase 1" {
		t.Fatalf("Birch sub-customer title %q, want %q", got, "Birch Mills : Phase 1")
	}
	if got := find("alder")["customer:"+alder.Id].Title; got != "Alder Farms" {
		t.Fatalf("top-level customer title %q, want %q", got, "Alder Farms")
	}
	// The parent join only labels the hit: a sub-customer whose own fields do
	// not match must not be found, or counted, through its parent's name.
	res, err := searchBooks(env.app, env.users.readOnly.Id, search.Query{Include: []string{"alder"}, Limit: 10})
	if err != nil {
		t.Fatal(err)
	}
	if want := "customer:" + alder.Id; rowIDs(res.Rows) != want || res.Total != 1 {
		t.Fatalf("alder found rows %s total %d, want %s total 1", rowIDs(res.Rows), res.Total, want)
	}
}

// Page 1 and page 2 together are the whole interleaved list: no row repeats
// and none goes missing, even though the account list is longer than a page.
func TestSearch_PagesAcrossAllThreeKinds(t *testing.T) {
	env := newSearchEnv(t)
	var accounts, entries, customers []string
	for i := range 7 {
		a := mkAccount(t, env.app, fmt.Sprintf("Wombat Fund %d", i), "bank", "checking")
		accounts = append(accounts, "account:"+a.Id)
	}
	for _, date := range []string{"2026-05-03", "2026-05-02"} {
		e := env.sale(t, date, 100)
		setMemo(t, env, e.Id, "Wombat deposit "+date)
		entries = append(entries, "entry:"+e.Id)
	}
	for _, name := range []string{"Wombat Analytics", "Wombat Bakery", "Wombat Cartage"} {
		c := mkCustomer(t, env.app, name, "")
		customers = append(customers, "customer:"+c.Id)
	}
	want := []string{
		accounts[0], entries[0], customers[0],
		accounts[1], entries[1], customers[1],
		accounts[2], customers[2],
		accounts[3], accounts[4], accounts[5], accounts[6],
	}
	const limit = 6
	query := func(offset int) search.Result {
		t.Helper()
		res, err := searchBooks(env.app, env.users.readOnly.Id, search.Query{Include: []string{"wombat"}, Limit: limit, Offset: offset})
		if err != nil {
			t.Fatal(err)
		}
		return res
	}
	first, second := query(0), query(limit)
	if got := rowIDs(first.Rows); got != strings.Join(want[:limit], ",") {
		t.Fatalf("page 1 %s, want %s", got, strings.Join(want[:limit], ","))
	}
	if got := rowIDs(second.Rows); got != strings.Join(want[limit:], ",") {
		t.Fatalf("page 2 %s, want %s", got, strings.Join(want[limit:], ","))
	}
	if first.Total != len(want) || second.Total != len(want) {
		t.Fatalf("totals %d and %d, want %d", first.Total, second.Total, len(want))
	}
}

// Customers, vendors and products come in their lists' order (sort_key): case
// is folded, so "ocelot Cove" sorts among the c's, not after every capital,
// and a sub-customer comes right after its parent.
func TestSearch_OrdersPartiesAndProductsAsTheirListsDo(t *testing.T) {
	env := newSearchEnv(t)
	alder := mkCustomer(t, env.app, "Ocelot Alder", "")
	mill := mkCustomer(t, env.app, "Ocelot Mill", "")
	basin := mkCustomer(t, env.app, "Ocelot Basin", mill.Id)
	cove := mkCustomer(t, env.app, "ocelot Cove", "")
	zinc := mkVendor(t, env.app, "Ocelot Zinc")
	brass := mkVendor(t, env.app, "ocelot Brass")
	income := mkIncomeAccount(t, env.app)
	zest := mkService(t, env.app, "Ocelot Zest", income)
	bolt := mkService(t, env.app, "ocelot Bolt", income)
	res, err := searchBooks(env.app, env.users.readOnly.Id, search.Query{Include: []string{"ocelot"}, Limit: 20})
	if err != nil {
		t.Fatal(err)
	}
	want := map[string]string{
		"customers": "customer:" + alder.Id + ",customer:" + cove.Id + ",customer:" + mill.Id + ",customer:" + basin.Id,
		"vendors":   "vendor:" + brass.Id + ",vendor:" + zinc.Id,
		"products":  "product:" + bolt.Id + ",product:" + zest.Id,
	}
	got := map[string]string{
		"customers": rowIDs(customerRows(res.Rows)),
		"vendors":   rowIDs(vendorRows(res.Rows)),
		"products":  rowIDs(productRows(res.Rows)),
	}
	for kind := range want {
		if got[kind] != want[kind] {
			t.Fatalf("%s in order %s, want %s", kind, got[kind], want[kind])
		}
	}
}

func invoiceRows(rows []search.Row) map[string]search.Row {
	out := map[string]search.Row{}
	for _, r := range rows {
		if strings.HasPrefix(r.ID, "invoice:") {
			out[r.ID] = r
		}
	}
	return out
}

// Search finds invoices, drafts included (spec Q13): by memo, by the
// customer's name and by number. A row opens the invoice (id invoice:<id>,
// kind invoice) and is titled "Invoice 1001 · <Customer>" or "Draft invoice ·
// <Customer>".
func TestSearch_FindsInvoices(t *testing.T) {
	env := newSearchEnv(t)
	registerSalesDocGuards(env.app, invoiceKind)
	ie := invoiceEnvOn(t, env)
	posted := ie.mkInvoice(t, map[string]any{"memo": "sweep of the annex"})
	mkInvoiceLine(t, env.app, posted, 0, item(ie.service, 1, 45000, false))
	mustPostInvoice(t, env.app, posted.Id, env.users.bookkeeper.Id)
	draft := ie.mkInvoice(t, map[string]any{"memo": "second sweep"})
	mkInvoiceLine(t, env.app, draft, 0, item(ie.service, 1, 1000, false))

	find := func(term string) map[string]search.Row {
		t.Helper()
		res, err := searchBooks(env.app, env.users.readOnly.Id, search.Query{Include: []string{term}, Limit: 20})
		if err != nil {
			t.Fatal(err)
		}
		return invoiceRows(res.Rows)
	}
	want := map[string]string{
		"invoice:" + posted.Id: "Invoice 1001 · Harborview Dental",
		"invoice:" + draft.Id:  "Draft invoice · Harborview Dental",
	}
	for _, term := range []string{"sweep", "harborview"} {
		rows := find(term)
		if len(rows) != len(want) {
			t.Errorf("%q found invoice rows %v, want %d", term, rows, len(want))
		}
		for id, title := range want {
			r, ok := rows[id]
			if !ok {
				t.Errorf("%q did not find %s", term, id)
				continue
			}
			if r.Title != title || r.Fields["kind"] != "invoice" {
				t.Errorf("%q row %s title %q kind %v, want %q, invoice", term, id, r.Title, r.Fields["kind"], title)
			}
		}
	}
	if rows := find("1001"); len(rows) != 1 || rows["invoice:"+posted.Id].Title != want["invoice:"+posted.Id] {
		t.Errorf("1001 found invoice rows %v, want only invoice 1001", rows)
	}

	// The words of one query may fall in different places: each word must match
	// the invoice's own row (number, memo, message) or its customer's name.
	findAll := func(terms ...string) map[string]search.Row {
		t.Helper()
		res, err := searchBooks(env.app, env.users.readOnly.Id, search.Query{Include: terms, Limit: 20})
		if err != nil {
			t.Fatal(err)
		}
		return invoiceRows(res.Rows)
	}
	for _, terms := range [][]string{{"harborview", "1001"}, {"harborview", "annex"}} {
		if rows := findAll(terms...); len(rows) != 1 || rows["invoice:"+posted.Id].Title != want["invoice:"+posted.Id] {
			t.Errorf("%q found invoice rows %v, want only invoice 1001", terms, rows)
		}
	}
	if rows := findAll("dental", "sweep"); len(rows) != len(want) {
		t.Errorf(`["dental" "sweep"] found invoice rows %v, want both invoices`, rows)
	}
	if rows := findAll("harborview", "zeppelin"); len(rows) != 0 {
		t.Errorf(`["harborview" "zeppelin"] found invoice rows %v, want none: no row holds "zeppelin"`, rows)
	}
}

func TestSearch_FindsInactiveCustomers(t *testing.T) {
	env := newSearchEnv(t)
	dormant := mkSearchCustomer(t, env, map[string]any{"display_name": "Juniper Hollow", "inactive": true})
	res, err := searchBooks(env.app, env.users.readOnly.Id, search.Query{Include: []string{"juniper"}, Limit: 10})
	if err != nil {
		t.Fatal(err)
	}
	rows := customerRows(res.Rows)
	if rowIDs(rows) != "customer:"+dormant.Id {
		t.Fatalf("juniper found customers %q, want customer:%s", rowIDs(rows), dormant.Id)
	}
	if rows[0].Fields["kind"] != "customer" || rows[0].Fields["inactive"] != true {
		t.Fatalf("inactive customer row fields %v", rows[0].Fields)
	}
}

func salesReceiptRows(rows []search.Row) map[string]search.Row {
	out := map[string]search.Row{}
	for _, r := range rows {
		if strings.HasPrefix(r.ID, "sales_receipt:") {
			out[r.ID] = r
		}
	}
	return out
}

// Spec §3.10: search finds sales receipts, drafts included, by number, the
// customer's name, reference no., memo and message. A row opens the receipt
// (id sales_receipt:<id>, kind sales_receipt) and is titled "Sales receipt
// <n> · <Customer>", "Draft sales receipt · <Customer>", or "Sales receipt
// <n>" with no customer.
func TestSearch_FindsSalesReceipts(t *testing.T) {
	app := newBooksApp(t)
	registerLedger(app)
	registerSearchIndex(&pocketbase.PocketBase{App: app})
	registerSalesDocGuards(app, salesReceiptKind)
	bindSalesDocHosts(t, app)
	re := receiptEnvOn(t, app)
	actor := re.users.bookkeeper.Id

	postedDraft := re.mkReceipt(t, map[string]any{"reference_no": "zx41837", "memo": "lobby espresso machine"})
	mkReceiptLine(t, app, postedDraft, 0, item(re.service, 1, 45000, false))
	posted := mustPostReceipt(t, app, postedDraft.Id, actor)
	walkInDraft := re.mkReceipt(t, map[string]any{"customer": "", "memo": "counter sale of cables"})
	mkReceiptLine(t, app, walkInDraft, 0, item(re.service, 1, 1500, false))
	walkIn := mustPostReceipt(t, app, walkInDraft.Id, actor)
	draft := re.mkReceipt(t, map[string]any{"message": "Thank you for the quick visit"})
	mkReceiptLine(t, app, draft, 0, item(re.service, 1, 1000, false))

	postedNumber, walkInNumber := posted.GetString("number"), walkIn.GetString("number")
	if postedNumber == "" || walkInNumber == "" {
		t.Fatalf("posted numbers %q and %q, want both numbered", postedNumber, walkInNumber)
	}
	titles := map[string]string{
		"sales_receipt:" + posted.Id: "Sales receipt " + postedNumber + " · Harborview Dental",
		"sales_receipt:" + walkIn.Id: "Sales receipt " + walkInNumber,
		"sales_receipt:" + draft.Id:  "Draft sales receipt · Harborview Dental",
	}

	find := func(terms ...string) map[string]search.Row {
		t.Helper()
		res, err := searchBooks(app, re.users.readOnly.Id, search.Query{Include: terms, Limit: 20})
		if err != nil {
			t.Fatal(err)
		}
		return salesReceiptRows(res.Rows)
	}
	requireOnly := func(terms []string, ids ...string) {
		t.Helper()
		rows := find(terms...)
		if len(rows) != len(ids) {
			t.Errorf("%q found sales receipt rows %v, want %d", terms, rows, len(ids))
		}
		for _, id := range ids {
			r, ok := rows[id]
			if !ok {
				t.Errorf("%q did not find %s", terms, id)
				continue
			}
			if r.Title != titles[id] || r.Fields["kind"] != "sales_receipt" {
				t.Errorf("%q row %s title %q kind %v, want %q, sales_receipt", terms, id, r.Title, r.Fields["kind"], titles[id])
			}
		}
	}

	requireOnly([]string{"harborview", postedNumber}, "sales_receipt:"+posted.Id)
	requireOnly([]string{"harborview"}, "sales_receipt:"+posted.Id, "sales_receipt:"+draft.Id)
	requireOnly([]string{walkInNumber}, "sales_receipt:"+walkIn.Id)
	requireOnly([]string{"zx41837"}, "sales_receipt:"+posted.Id)
	requireOnly([]string{"espresso"}, "sales_receipt:"+posted.Id)
	requireOnly([]string{"cables"}, "sales_receipt:"+walkIn.Id)
	requireOnly([]string{"quick", "visit"}, "sales_receipt:"+draft.Id)
}

func creditMemoRows(rows []search.Row) map[string]search.Row {
	out := map[string]search.Row{}
	for _, r := range rows {
		if strings.HasPrefix(r.ID, "credit_memo:") {
			out[r.ID] = r
		}
	}
	return out
}

// Credit memo spec §3.10: search finds credit memos, drafts included, by
// number, the customer's name, memo and message. A row opens the memo (id
// credit_memo:<id>, kind credit_memo) and is titled "Credit memo <n> ·
// <Customer>" or "Draft credit memo · <Customer>".
func TestSearch_FindsCreditMemos(t *testing.T) {
	app := newBooksApp(t)
	registerLedger(app)
	registerSearchIndex(&pocketbase.PocketBase{App: app})
	registerSalesDocGuards(app, invoiceKind)
	registerSalesDocGuards(app, creditMemoKind)
	bindHostsByKey(t, app, invoiceKind.HostKey, creditMemoHostKey)
	ce := creditMemoEnvOn(t, app)

	postedDraft := ce.mkCreditMemo(t, map[string]any{"memo": "returned qx58210 router"})
	mkCreditMemoLine(t, app, postedDraft, 0, item(ce.service, 1, 45000, false))
	posted := mustPostCreditMemo(t, app, postedDraft.Id, ce.users.bookkeeper.Id)
	draft := ce.mkCreditMemo(t, map[string]any{"message": "Sorry about the zw77314 delay"})
	mkCreditMemoLine(t, app, draft, 0, item(ce.service, 1, 1000, false))

	number := posted.GetString("number")
	if number == "" {
		t.Fatal("the posted credit memo has no number")
	}
	titles := map[string]string{
		"credit_memo:" + posted.Id: "Credit memo " + number + " · Harborview Dental",
		"credit_memo:" + draft.Id:  "Draft credit memo · Harborview Dental",
	}
	requireOnly := func(terms []string, ids ...string) {
		t.Helper()
		res, err := searchBooks(app, ce.users.readOnly.Id, search.Query{Include: terms, Limit: 20})
		if err != nil {
			t.Fatal(err)
		}
		rows := creditMemoRows(res.Rows)
		if len(rows) != len(ids) {
			t.Errorf("%q found credit memo rows %v, want %d", terms, rows, len(ids))
		}
		for _, id := range ids {
			r, ok := rows[id]
			if !ok {
				t.Errorf("%q did not find %s", terms, id)
				continue
			}
			if r.Title != titles[id] || r.Fields["kind"] != "credit_memo" {
				t.Errorf("%q row %s title %q kind %v, want %q, credit_memo", terms, id, r.Title, r.Fields["kind"], titles[id])
			}
		}
	}

	requireOnly([]string{"harborview"}, "credit_memo:"+posted.Id, "credit_memo:"+draft.Id)
	requireOnly([]string{"harborview", number}, "credit_memo:"+posted.Id)
	requireOnly([]string{"qx58210"}, "credit_memo:"+posted.Id)
	requireOnly([]string{"zw77314"}, "credit_memo:"+draft.Id)
}

func depositRows(rows []search.Row) map[string]search.Row {
	out := map[string]search.Row{}
	for _, r := range rows {
		if strings.HasPrefix(r.ID, "deposit:") {
			out[r.ID] = r
		}
	}
	return out
}

// Bank deposit spec §3.7: search finds deposits, drafts included, by number
// and memo. A row opens the deposit (id deposit:<id>, kind deposit) and is
// titled "Deposit <n> · <Deposit to>", or "Draft deposit". A reader with no
// Books access finds none.
func TestSearch_FindsDeposits(t *testing.T) {
	app := newBooksApp(t)
	registerLedger(app)
	registerSearchIndex(&pocketbase.PocketBase{App: app})
	registerDepositGuards(app)
	de := depositEnvOn(t, app)

	postedDraft := de.mkDeposit(t, map[string]any{"memo": "friday kp30417 bank run", "deposit_to": de.savings.Id})
	mkDepositItem(t, app, postedDraft, de.undepositedItem(t, de.undeposited, depositItemDay, 5000, "Check one"), 0)
	posted := mustPostDeposit(t, app, postedDraft.Id, de.users.bookkeeper.Id)
	draft := de.mkDeposit(t, map[string]any{"memo": "pending wq62093 deposit"})

	number := posted.GetString("number")
	if number != "1001" {
		t.Fatalf("posted deposit number %q, want 1001", number)
	}
	titles := map[string]string{
		"deposit:" + posted.Id: "Deposit 1001 · 1010 Business Savings",
		"deposit:" + draft.Id:  "Draft deposit",
	}
	requireOnly := func(terms []string, ids ...string) {
		t.Helper()
		res, err := searchBooks(app, de.users.readOnly.Id, search.Query{Include: terms, Limit: 20})
		if err != nil {
			t.Fatal(err)
		}
		rows := depositRows(res.Rows)
		if len(rows) != len(ids) {
			t.Errorf("%q found deposit rows %v, want %d", terms, rows, len(ids))
		}
		for _, id := range ids {
			r, ok := rows[id]
			if !ok {
				t.Errorf("%q did not find %s", terms, id)
				continue
			}
			if r.Title != titles[id] || r.Fields["kind"] != "deposit" {
				t.Errorf("%q row %s title %q kind %v, want %q, deposit", terms, id, r.Title, r.Fields["kind"], titles[id])
			}
		}
	}

	requireOnly([]string{number}, "deposit:"+posted.Id)
	requireOnly([]string{"kp30417"}, "deposit:"+posted.Id)
	requireOnly([]string{"wq62093"}, "deposit:"+draft.Id)

	res, err := searchBooks(app, de.users.none.Id, search.Query{Include: []string{"kp30417"}, Limit: 20})
	if err != nil || len(depositRows(res.Rows)) != 0 || res.Total != 0 {
		t.Errorf("a reader with no Books access found %v (total %d), err %v", rowIDs(res.Rows), res.Total, err)
	}
}

func inventoryAdjustmentRows(rows []search.Row) map[string]search.Row {
	out := map[string]search.Row{}
	for _, r := range rows {
		if strings.HasPrefix(r.ID, "inventory_adjustment:") {
			out[r.ID] = r
		}
	}
	return out
}

// Inventory-adjust spec §3.5: search finds a posted inventory adjustment by its
// number and by a word of its memo. A row opens the adjustment (id
// inventory_adjustment:<id>, kind inventory_adjustment) and is titled
// "Inventory adjustment <number>", with no party. A reader with no Books access
// finds none.
func TestSearch_FindsInventoryAdjustments(t *testing.T) {
	app := newBooksApp(t)
	registerLedger(app)
	registerSearchIndex(&pocketbase.PocketBase{App: app})
	registerInventoryAdjustmentGuards(app)
	se := stockEnvOn(t, ledgerEnvOn(t, app))

	draft := se.draftAdjustment(t, "2026-07-01", se.stockIn(10, 1000))
	if err := setFieldsOf(app, inventoryAdjustmentsCollection, draft.Id, map[string]any{
		"memo": "cycle count, four rolls zb48213 damaged",
	}); err != nil {
		t.Fatalf("write the memo: %v", err)
	}
	if err := se.postAdjustment(draft.Id); err != nil {
		t.Fatalf("post: %v", err)
	}
	posted := reload(t, app, inventoryAdjustmentsCollection, draft.Id)
	number := posted.GetString("number")
	if number != "IA-1" {
		t.Fatalf("posted adjustment number %q, want IA-1", number)
	}
	id := "inventory_adjustment:" + posted.Id
	want := "Inventory adjustment IA-1"

	for _, terms := range [][]string{{number}, {"zb48213"}} {
		res, err := searchBooks(app, se.users.readOnly.Id, search.Query{Include: terms, Limit: 20})
		if err != nil {
			t.Fatal(err)
		}
		rows := inventoryAdjustmentRows(res.Rows)
		r, ok := rows[id]
		if !ok || len(rows) != 1 {
			t.Errorf("%q found adjustment rows %v, want only %s", terms, rowIDs(res.Rows), id)
			continue
		}
		if r.Title != want || r.Fields["kind"] != "inventory_adjustment" {
			t.Errorf("%q row title %q kind %v, want %q, inventory_adjustment", terms, r.Title, r.Fields["kind"], want)
		}
	}

	res, err := searchBooks(app, se.users.none.Id, search.Query{Include: []string{"zb48213"}, Limit: 20})
	if err != nil || len(inventoryAdjustmentRows(res.Rows)) != 0 || res.Total != 0 {
		t.Errorf("a reader with no Books access found %v (total %d), err %v", rowIDs(res.Rows), res.Total, err)
	}
}

func refundReceiptRows(rows []search.Row) map[string]search.Row {
	out := map[string]search.Row{}
	for _, r := range rows {
		if strings.HasPrefix(r.ID, "refund_receipt:") {
			out[r.ID] = r
		}
	}
	return out
}

// Refund receipt spec: search finds refund receipts, drafts included, by
// number, reference no., memo and message. A row opens the refund (id
// refund_receipt:<id>, kind refund_receipt) and is titled "Refund receipt <n>
// · <Customer>", "Refund receipt <n>" with no customer, or "Draft refund
// receipt · <Customer>". A reader with no Books access finds none.
func TestSearch_FindsRefundReceipts(t *testing.T) {
	app := newBooksApp(t)
	registerLedger(app)
	registerSearchIndex(&pocketbase.PocketBase{App: app})
	registerSalesDocGuards(app, salesReceiptKind)
	registerSalesDocGuards(app, creditMemoKind)
	registerSalesDocGuards(app, refundReceiptKind)
	bindHostsByKey(t, app, salesReceiptKind.HostKey, creditMemoHostKey, refundReceiptHostKey)
	rr := refundReceiptEnvOn(t, app)

	postedDraft := rr.mkRefundReceipt(t, map[string]any{
		"reference_no": "rk40916", "memo": "returned qv52817 router", "message": "Thanks for the zt63028 visit",
	})
	mkRefundReceiptLine(t, app, postedDraft, 0, item(rr.service, 1, 45000, false))
	posted := mustPostRefundReceipt(t, app, postedDraft.Id, rr.users.bookkeeper.Id)
	walkInDraft := rr.mkRefundReceipt(t, map[string]any{"customer": "", "memo": "counter qm71524 return"})
	mkRefundReceiptLine(t, app, walkInDraft, 0, item(rr.service, 1, 2000, false))
	walkIn := mustPostRefundReceipt(t, app, walkInDraft.Id, rr.users.bookkeeper.Id)
	draft := rr.mkRefundReceipt(t, map[string]any{"memo": "pending qd84339 refund"})
	mkRefundReceiptLine(t, app, draft, 0, item(rr.service, 1, 1000, false))

	number, walkInNumber := posted.GetString("number"), walkIn.GetString("number")
	if number == "" || walkInNumber == "" {
		t.Fatalf("posted refund numbers %q, %q; want both set", number, walkInNumber)
	}
	titles := map[string]string{
		"refund_receipt:" + posted.Id: "Refund receipt " + number + " · Harborview Dental",
		"refund_receipt:" + walkIn.Id: "Refund receipt " + walkInNumber,
		"refund_receipt:" + draft.Id:  "Draft refund receipt · Harborview Dental",
	}
	requireOnly := func(terms []string, ids ...string) {
		t.Helper()
		res, err := searchBooks(app, rr.users.readOnly.Id, search.Query{Include: terms, Limit: 20})
		if err != nil {
			t.Fatal(err)
		}
		rows := refundReceiptRows(res.Rows)
		if len(rows) != len(ids) {
			t.Errorf("%q found refund receipt rows %v, want %d", terms, rows, len(ids))
		}
		for _, id := range ids {
			r, ok := rows[id]
			if !ok {
				t.Errorf("%q did not find %s", terms, id)
				continue
			}
			if r.Title != titles[id] || r.Fields["kind"] != "refund_receipt" {
				t.Errorf("%q row %s title %q kind %v, want %q, refund_receipt", terms, id, r.Title, r.Fields["kind"], titles[id])
			}
		}
	}

	requireOnly([]string{"harborview", number}, "refund_receipt:"+posted.Id)
	requireOnly([]string{"rk40916"}, "refund_receipt:"+posted.Id)
	requireOnly([]string{"qv52817"}, "refund_receipt:"+posted.Id)
	requireOnly([]string{"zt63028"}, "refund_receipt:"+posted.Id)
	requireOnly([]string{"qm71524"}, "refund_receipt:"+walkIn.Id)
	requireOnly([]string{"qd84339"}, "refund_receipt:"+draft.Id)

	res, err := searchBooks(app, rr.users.none.Id, search.Query{Include: []string{"rk40916"}, Limit: 20})
	if err != nil || len(refundReceiptRows(res.Rows)) != 0 || res.Total != 0 {
		t.Errorf("a reader with no Books access found %v (total %d), err %v", rowIDs(res.Rows), res.Total, err)
	}
}

func estimateRows(rows []search.Row) map[string]search.Row {
	out := map[string]search.Row{}
	for _, r := range rows {
		if strings.HasPrefix(r.ID, "estimate:") {
			out[r.ID] = r
		}
	}
	return out
}

// Spec §3.11: search finds estimates by number, message, memo and the
// customer's name. A row opens the estimate (id estimate:<id>, kind estimate)
// and is titled "Estimate <n> · <Customer>".
func TestSearch_FindsEstimates(t *testing.T) {
	app := newBooksApp(t)
	registerLedger(app)
	registerSearchIndex(&pocketbase.PocketBase{App: app})
	registerSalesDocGuards(app, estimateKind)
	bindEstimateHost(t, app)
	re := receiptEnvOn(t, app)
	ee := &estimateEnv{receiptEnv: re}

	lakeshore := mkCustomer(t, app, "Dr. Mira Okafor", "")
	if err := setCustomer(t, app, lakeshore.Id, map[string]any{"company": "Lakeshore Orthodontics PLLC"}); err != nil {
		t.Fatalf("give Dr. Mira Okafor her company: %v", err)
	}

	annex := ee.mkEstimate(t, map[string]any{"memo": "annex quokka rewiring"})
	gala := ee.mkEstimate(t, map[string]any{"message": "Prices hold for the zebrafinch gala"})
	braces := ee.mkEstimate(t, map[string]any{"customer": lakeshore.Id})

	numberOf := func(r *core.Record) string {
		t.Helper()
		n := reload(t, app, "books_estimates", r.Id).GetString("number")
		if n == "" {
			t.Fatalf("estimate %s has no number", r.Id)
		}
		return n
	}
	annexNumber, galaNumber, bracesNumber := numberOf(annex), numberOf(gala), numberOf(braces)
	titles := map[string]string{
		"estimate:" + annex.Id:  "Estimate " + annexNumber + " · Harborview Dental",
		"estimate:" + gala.Id:   "Estimate " + galaNumber + " · Harborview Dental",
		"estimate:" + braces.Id: "Estimate " + bracesNumber + " · Dr. Mira Okafor",
	}

	requireOnly := func(terms []string, ids ...string) {
		t.Helper()
		res, err := searchBooks(app, re.users.readOnly.Id, search.Query{Include: terms, Limit: 20})
		if err != nil {
			t.Fatal(err)
		}
		rows := estimateRows(res.Rows)
		if len(rows) != len(ids) {
			t.Errorf("%q found estimate rows %v, want %d", terms, rows, len(ids))
		}
		for _, id := range ids {
			r, ok := rows[id]
			if !ok {
				t.Errorf("%q did not find %s", terms, id)
				continue
			}
			if r.Title != titles[id] || r.Fields["kind"] != "estimate" {
				t.Errorf("%q row %s title %q kind %v, want %q, estimate", terms, id, r.Title, r.Fields["kind"], titles[id])
			}
		}
	}

	requireOnly([]string{"harborview", annexNumber}, "estimate:"+annex.Id)
	requireOnly([]string{"harborview"}, "estimate:"+annex.Id, "estimate:"+gala.Id)
	requireOnly([]string{"quokka"}, "estimate:"+annex.Id)
	requireOnly([]string{"zebrafinch"}, "estimate:"+gala.Id)
	requireOnly([]string{"orthodontics"}, "estimate:"+braces.Id)
}

func purchaseOrderRows(rows []search.Row) map[string]search.Row {
	out := map[string]search.Row{}
	for _, r := range rows {
		if strings.HasPrefix(r.ID, "purchase_order:") {
			out[r.ID] = r
		}
	}
	return out
}

// Spec §3.9: search finds purchase orders by number, memo, message and the
// vendor's name. A row opens the order (id purchase_order:<id>, kind
// purchase_order) and is titled "Purchase order <n> · <Vendor>".
func TestSearch_FindsPurchaseOrders(t *testing.T) {
	app := newBooksApp(t)
	registerLedger(app)
	registerSearchIndex(&pocketbase.PocketBase{App: app})
	registerSalesDocGuards(app, purchaseOrderKind)
	bindHostsByKey(t, app, purchaseOrderKind.HostKey)
	be := billEnvOn(t, ledgerEnvOn(t, app))

	annex := mkPO(t, app, be.summit, map[string]any{"memo": "annex quokka rewiring"})
	dock := mkPO(t, app, be.summit, map[string]any{"message": "Deliver to the zebrafinch dock"})
	mkPO(t, app, be.summit, nil)
	refresh := mkPO(t, app, be.officeSupply, nil)

	titles := map[string]string{
		"purchase_order:" + annex.Id:   "Purchase order 1001 · Summit IT Services",
		"purchase_order:" + dock.Id:    "Purchase order 1002 · Summit IT Services",
		"purchase_order:" + refresh.Id: "Purchase order 1004 · Office Supply World",
	}
	requireOnly := func(terms []string, ids ...string) {
		t.Helper()
		res, err := searchBooks(app, be.users.readOnly.Id, search.Query{Include: terms, Limit: 20})
		if err != nil {
			t.Fatal(err)
		}
		rows := purchaseOrderRows(res.Rows)
		if len(rows) != len(ids) {
			t.Errorf("%q found purchase order rows %v, want %d", terms, rows, len(ids))
		}
		for _, id := range ids {
			r, ok := rows[id]
			if !ok {
				t.Errorf("%q did not find %s", terms, id)
				continue
			}
			if r.Title != titles[id] || r.Fields["kind"] != "purchase_order" {
				t.Errorf("%q row %s title %q kind %v, want %q, purchase_order", terms, id, r.Title, r.Fields["kind"], titles[id])
			}
		}
	}

	requireOnly([]string{"1004"}, "purchase_order:"+refresh.Id)
	requireOnly([]string{"office", "supply"}, "purchase_order:"+refresh.Id)
	requireOnly([]string{"quokka"}, "purchase_order:"+annex.Id)
	requireOnly([]string{"zebrafinch"}, "purchase_order:"+dock.Id)

	res, err := searchBooks(app, be.users.none.Id, search.Query{Include: []string{"quokka"}, Limit: 20})
	if err != nil || len(purchaseOrderRows(res.Rows)) != 0 {
		t.Errorf("a user with no Books access found %v, err %v", rowIDs(res.Rows), err)
	}
}

func billRows(rows []search.Row) map[string]search.Row {
	out := map[string]search.Row{}
	for _, r := range rows {
		if strings.HasPrefix(r.ID, "bill:") {
			out[r.ID] = r
		}
	}
	return out
}

// Spec §3.10: search finds bills, drafts included, by number, the vendor's
// bill no., memo and the vendor's name. A row opens the bill (id bill:<id>,
// kind bill) and is titled "Bill <n> · <Vendor>" or "Draft bill · <Vendor>".
// A void bill stays findable, and a renamed vendor finds its bills with no
// reindex.
func TestSearch_FindsBills(t *testing.T) {
	env := newSearchEnv(t)
	registerSalesDocGuards(env.app, billKind)
	bindHostsByKey(t, env.app, billKind.HostKey)
	be := billEnvOn(t, env)
	app, actor := env.app, env.users.bookkeeper.Id

	postedDraft := mkBill(t, app, be.summit, map[string]any{"ref_no": "zr58214", "memo": "rack quokka cabling"})
	mkBillLine(t, app, postedDraft, 0, accountLine(be.software, 12500))
	posted := mustPostBill(t, app, postedDraft.Id, actor)
	draft := mkBill(t, app, be.officeSupply, map[string]any{"memo": "toner zebrafinch reorder"})
	mkBillLine(t, app, draft, 0, accountLine(be.designTools, 4000))
	voidedDraft := mkBill(t, app, be.summit, map[string]any{"memo": "duplicate wombat charge"})
	mkBillLine(t, app, voidedDraft, 0, accountLine(be.software, 3000))
	mustPostBill(t, app, voidedDraft.Id, actor)
	if err := voidBillAs(app, voidedDraft.Id, actor); err != nil {
		t.Fatalf("void bill: %v", err)
	}
	voided := reload(t, app, "books_bills", voidedDraft.Id)

	postedNumber, voidedNumber := posted.GetString("number"), voided.GetString("number")
	if postedNumber == "" || voidedNumber == "" || voided.GetString("status") != statusVoid {
		t.Fatalf("numbers %q and %q, voided status %q: want two numbered bills, one void",
			postedNumber, voidedNumber, voided.GetString("status"))
	}
	titles := map[string]string{
		"bill:" + posted.Id: "Bill " + postedNumber + " · Summit IT Services",
		"bill:" + draft.Id:  "Draft bill · Office Supply World",
		"bill:" + voided.Id: "Bill " + voidedNumber + " (void) · Summit IT Services",
	}

	requireOnly := func(terms []string, ids ...string) {
		t.Helper()
		res, err := searchBooks(app, env.users.readOnly.Id, search.Query{Include: terms, Limit: 20})
		if err != nil {
			t.Fatal(err)
		}
		rows := billRows(res.Rows)
		if len(rows) != len(ids) {
			t.Errorf("%q found bill rows %v, want %d", terms, rows, len(ids))
		}
		for _, id := range ids {
			r, ok := rows[id]
			if !ok {
				t.Errorf("%q did not find %s", terms, id)
				continue
			}
			if r.Title != titles[id] || r.Fields["kind"] != "bill" {
				t.Errorf("%q row %s title %q kind %v, want %q, bill", terms, id, r.Title, r.Fields["kind"], titles[id])
			}
		}
	}

	requireOnly([]string{"summit", postedNumber}, "bill:"+posted.Id)
	requireOnly([]string{"summit"}, "bill:"+posted.Id, "bill:"+voided.Id)
	requireOnly([]string{"office", "supply"}, "bill:"+draft.Id)
	requireOnly([]string{"zr58214"}, "bill:"+posted.Id)
	requireOnly([]string{"quokka"}, "bill:"+posted.Id)
	requireOnly([]string{"zebrafinch"}, "bill:"+draft.Id)
	requireOnly([]string{"wombat"}, "bill:"+voided.Id)

	// A renamed vendor finds its bills by the new name, with the new name in
	// the title; the old name finds none.
	setField(t, app, be.summit, "display_name", "Tamsin Networks")
	titles["bill:"+posted.Id] = "Bill " + postedNumber + " · Tamsin Networks"
	titles["bill:"+voided.Id] = "Bill " + voidedNumber + " (void) · Tamsin Networks"
	requireOnly([]string{"tamsin"}, "bill:"+posted.Id, "bill:"+voided.Id)
	requireOnly([]string{"summit"})
}

// Vendor credit spec §4 (the server half of search, checkpoint 1): search
// finds vendor credits, drafts included, by number, the vendor's credit no.,
// memo and the vendor's name. A row opens the credit (id
// vendor_credit:<id>, kind vendor_credit) and is titled "Vendor credit <n> ·
// <Vendor>" or "Draft vendor credit · <Vendor>".
func TestSearch_FindsVendorCredits(t *testing.T) {
	env := newSearchEnv(t)
	registerSalesDocGuards(env.app, vendorCreditKind)
	bindVendorCreditHost(t, env.app)
	ve := vendorCreditEnvOn(t, env)
	app, actor := env.app, env.users.bookkeeper.Id

	postedDraft := ve.mkVendorCredit(t, ve.pacificPower, map[string]any{"ref_no": "CM-zx88417", "memo": "overbilled meridian kilowatts"})
	mkVendorCreditLine(t, app, postedDraft, 0, accountLine(ve.rent, 5000))
	posted := mustPostVendorCredit(t, app, postedDraft.Id, actor)
	draft := ve.mkVendorCredit(t, ve.officeSupply, map[string]any{"memo": "returned capybara toner"})
	mkVendorCreditLine(t, app, draft, 0, accountLine(ve.designTools, 4000))

	postedNumber := posted.GetString("number")
	if postedNumber == "" {
		t.Fatal("the posted vendor credit has no number")
	}
	titles := map[string]string{
		"vendor_credit:" + posted.Id: "Vendor credit " + postedNumber + " · Pacific Power",
		"vendor_credit:" + draft.Id:  "Draft vendor credit · Office Supply World",
	}

	requireOnly := func(terms []string, ids ...string) {
		t.Helper()
		res, err := searchBooks(app, env.users.readOnly.Id, search.Query{Include: terms, Limit: 20})
		if err != nil {
			t.Fatal(err)
		}
		rows := map[string]search.Row{}
		for _, r := range res.Rows {
			if strings.HasPrefix(r.ID, "vendor_credit:") {
				rows[r.ID] = r
			}
		}
		if len(rows) != len(ids) {
			t.Errorf("%q found vendor credit rows %v, want %d", terms, rows, len(ids))
		}
		for _, id := range ids {
			r, ok := rows[id]
			if !ok {
				t.Errorf("%q did not find %s", terms, id)
				continue
			}
			if r.Title != titles[id] || r.Fields["kind"] != "vendor_credit" {
				t.Errorf("%q row %s title %q kind %v, want %q, vendor_credit", terms, id, r.Title, r.Fields["kind"], titles[id])
			}
		}
	}

	requireOnly([]string{"pacific", postedNumber}, "vendor_credit:"+posted.Id)
	requireOnly([]string{"zx88417"}, "vendor_credit:"+posted.Id)
	requireOnly([]string{"meridian"}, "vendor_credit:"+posted.Id)
	requireOnly([]string{"pacific", "power"}, "vendor_credit:"+posted.Id)
	requireOnly([]string{"office", "supply"}, "vendor_credit:"+draft.Id)
	requireOnly([]string{"capybara"}, "vendor_credit:"+draft.Id)
}

// Vendor refund spec §3.11: search finds vendor refunds, drafts included, by
// number, reference no., memo and the vendor's name. A row opens the refund
// (id vendor_refund:<id>, kind vendor_refund) and is titled "Vendor refund
// <n> · <Vendor>" or "Draft vendor refund · <Vendor>". The index follows an
// update: a draft found as a draft is found by its number once posted.
func TestSearch_FindsVendorRefunds(t *testing.T) {
	re := newRefundEnv(t)
	registerSearchIndex(&pocketbase.PocketBase{App: re.app})
	app := re.app
	// The FTS sync indexes a record only when it is written, and newRefundEnv
	// wrote the vendors before the index existed, so write each one again.
	for _, v := range []*core.Record{re.pacificPower, re.officeSupply} {
		if err := app.Save(reload(t, app, v.Collection().Name, v.Id)); err != nil {
			t.Fatalf("re-save vendor %s: %v", v.Id, err)
		}
	}
	credit := re.postedCredit(t, re.pacificPower, vendorCreditDay, billAmount{re.rent, 30000})

	toPost := re.mkRefund(t, map[string]any{"amount": 15000, "reference_no": "RF-zx55120", "memo": "returned walrus deposit"})
	mkRefundLine(t, app, toPost, credit, 0, 15000)
	draft := re.mkRefund(t, map[string]any{"vendor": re.officeSupply.Id, "memo": "overpaid narwhal invoice"})

	titles := map[string]string{
		"vendor_refund:" + toPost.Id: "Draft vendor refund · Pacific Power",
		"vendor_refund:" + draft.Id:  "Draft vendor refund · Office Supply World",
	}
	requireOnly := func(terms []string, ids ...string) {
		t.Helper()
		res, err := searchBooks(app, re.users.readOnly.Id, search.Query{Include: terms, Limit: 20})
		if err != nil {
			t.Fatal(err)
		}
		rows := map[string]search.Row{}
		for _, r := range res.Rows {
			if strings.HasPrefix(r.ID, "vendor_refund:") {
				rows[r.ID] = r
			}
		}
		if len(rows) != len(ids) {
			t.Errorf("%q found vendor refund rows %v, want %d", terms, rows, len(ids))
		}
		for _, id := range ids {
			r, ok := rows[id]
			if !ok {
				t.Errorf("%q did not find %s", terms, id)
				continue
			}
			if r.Title != titles[id] || r.Fields["kind"] != "vendor_refund" {
				t.Errorf("%q row %s title %q kind %v, want %q, vendor_refund", terms, id, r.Title, r.Fields["kind"], titles[id])
			}
		}
	}

	requireOnly([]string{"walrus"}, "vendor_refund:"+toPost.Id)
	requireOnly([]string{"narwhal"}, "vendor_refund:"+draft.Id)
	requireOnly([]string{"office", "supply"}, "vendor_refund:"+draft.Id)

	posted := mustPostRefund(t, app, toPost.Id, re.users.bookkeeper.Id)
	number := posted.GetString("number")
	if number != "1001" {
		t.Fatalf("the posted refund's number %q, want 1001", number)
	}
	titles["vendor_refund:"+toPost.Id] = "Vendor refund 1001 · Pacific Power"
	requireOnly([]string{"pacific", number}, "vendor_refund:"+toPost.Id)
	requireOnly([]string{"zx55120"}, "vendor_refund:"+toPost.Id)
	requireOnly([]string{"walrus"}, "vendor_refund:"+toPost.Id)
	requireOnly([]string{"pacific", "power"}, "vendor_refund:"+toPost.Id)
}

// Write-off spec §4.3: search finds write-offs by number, memo and the
// customer's name. A row opens the write-off (id write_off:<id>, kind
// write_off) and is titled "Write-off <n> · <Customer>". A reader with no
// Books access finds none.
func TestSearch_FindsWriteOffs(t *testing.T) {
	we := newWriteOffEnv(t)
	registerSearchIndex(&pocketbase.PocketBase{App: we.app})
	app := we.app
	// The FTS sync indexes a record only when it is written, and newWriteOffEnv
	// wrote the customer before the index existed, so write it again.
	if err := app.Save(reload(t, app, "books_customers", we.customer.Id)); err != nil {
		t.Fatalf("re-save the customer: %v", err)
	}
	wo := we.mkWriteOff(t, we.postedInvoice(t, 30000), map[string]any{"memo": "bankrupt qw61837 clinic"})
	number := wo.GetString("number")
	if number != "1001" {
		t.Fatalf("the write-off's number %q, want 1001", number)
	}
	id := "write_off:" + wo.Id
	requireOnly := func(terms []string) {
		t.Helper()
		res, err := searchBooks(app, we.users.readOnly.Id, search.Query{Include: terms, Limit: 20})
		if err != nil {
			t.Fatal(err)
		}
		var found []search.Row
		for _, r := range res.Rows {
			if strings.HasPrefix(r.ID, "write_off:") {
				found = append(found, r)
			}
		}
		if len(found) != 1 || found[0].ID != id {
			t.Fatalf("%q found write-off rows %v, want only %s", terms, rowIDs(found), id)
		}
		if found[0].Title != "Write-off 1001 · Harborview Dental" || found[0].Fields["kind"] != "write_off" {
			t.Errorf("%q row title %q kind %v, want %q, write_off", terms, found[0].Title, found[0].Fields["kind"], "Write-off 1001 · Harborview Dental")
		}
	}

	requireOnly([]string{"qw61837"})
	requireOnly([]string{"harborview", number})
	requireOnly([]string{"harborview", "dental"})

	res, err := searchBooks(app, we.users.none.Id, search.Query{Include: []string{"qw61837"}, Limit: 20})
	if err != nil || len(res.Rows) != 0 || res.Total != 0 {
		t.Errorf("a reader with no Books access found %v (total %d), err %v", rowIDs(res.Rows), res.Total, err)
	}
}

func expenseRows(rows []search.Row) map[string]search.Row {
	out := map[string]search.Row{}
	for _, r := range rows {
		if strings.HasPrefix(r.ID, "expense:") {
			out[r.ID] = r
		}
	}
	return out
}

// Spec §3.11: search finds expenses, drafts included, by number, Ref no.,
// memo and the vendor's name. A row opens the expense (id expense:<id>, kind
// expense) and is titled "Expense <n> · <Vendor>" or "Draft expense ·
// <Vendor>", with no "· <vendor>" part when the expense has none. A void
// expense stays findable, and a renamed vendor finds its expenses with no
// reindex.
func TestSearch_FindsExpenses(t *testing.T) {
	env := newSearchEnv(t)
	registerSalesDocGuards(env.app, expenseKind)
	bindHostsByKey(t, env.app, expenseKind.HostKey)
	ee := expenseEnvOn(t, env)
	app, actor := env.app, env.users.bookkeeper.Id

	postedDraft := ee.mkExpense(t, map[string]any{"vendor": ee.summit.Id, "reference_no": "zq73019", "memo": "rack ocelot wiring"})
	mkExpenseLine(t, app, postedDraft, 0, accountLine(ee.software, 12500))
	posted := mustPostExpense(t, app, postedDraft.Id, actor)
	draft := ee.mkExpense(t, map[string]any{"vendor": ee.officeSupply.Id, "memo": "toner pangolin reorder"})
	mkExpenseLine(t, app, draft, 0, accountLine(ee.designTools, 4000))
	noVendorDraft := ee.mkExpense(t, map[string]any{"memo": "parking narwhal meter"})
	mkExpenseLine(t, app, noVendorDraft, 0, accountLine(ee.software, 1800))
	noVendor := mustPostExpense(t, app, noVendorDraft.Id, actor)
	noVendorUnposted := ee.mkExpense(t, map[string]any{"memo": "coffee axolotl beans"})
	mkExpenseLine(t, app, noVendorUnposted, 0, accountLine(ee.designTools, 2200))
	voidedDraft := ee.mkExpense(t, map[string]any{"vendor": ee.summit.Id, "memo": "duplicate capybara charge"})
	mkExpenseLine(t, app, voidedDraft, 0, accountLine(ee.software, 3000))
	mustPostExpense(t, app, voidedDraft.Id, actor)
	if err := voidExpenseAs(app, voidedDraft.Id, actor); err != nil {
		t.Fatalf("void expense: %v", err)
	}
	voided := reload(t, app, "books_expenses", voidedDraft.Id)

	postedNumber, noVendorNumber, voidedNumber := posted.GetString("number"), noVendor.GetString("number"), voided.GetString("number")
	if postedNumber == "" || noVendorNumber == "" || voidedNumber == "" || voided.GetString("status") != statusVoid {
		t.Fatalf("numbers %q, %q and %q, voided status %q: want three numbered expenses, one void",
			postedNumber, noVendorNumber, voidedNumber, voided.GetString("status"))
	}
	titles := map[string]string{
		"expense:" + posted.Id:           "Expense " + postedNumber + " · Summit IT Services",
		"expense:" + draft.Id:            "Draft expense · Office Supply World",
		"expense:" + noVendor.Id:         "Expense " + noVendorNumber,
		"expense:" + noVendorUnposted.Id: "Draft expense",
		"expense:" + voided.Id:           "Expense " + voidedNumber + " (void) · Summit IT Services",
	}

	requireOnly := func(terms []string, ids ...string) {
		t.Helper()
		res, err := searchBooks(app, env.users.readOnly.Id, search.Query{Include: terms, Limit: 20})
		if err != nil {
			t.Fatal(err)
		}
		rows := expenseRows(res.Rows)
		if len(rows) != len(ids) {
			t.Errorf("%q found expense rows %v, want %d", terms, rows, len(ids))
		}
		for _, id := range ids {
			r, ok := rows[id]
			if !ok {
				t.Errorf("%q did not find %s", terms, id)
				continue
			}
			if r.Title != titles[id] || r.Fields["kind"] != "expense" {
				t.Errorf("%q row %s title %q kind %v, want %q, expense", terms, id, r.Title, r.Fields["kind"], titles[id])
			}
		}
	}

	requireOnly([]string{"summit", postedNumber}, "expense:"+posted.Id)
	requireOnly([]string{"summit"}, "expense:"+posted.Id, "expense:"+voided.Id)
	requireOnly([]string{"office", "supply"}, "expense:"+draft.Id)
	requireOnly([]string{noVendorNumber}, "expense:"+noVendor.Id)
	requireOnly([]string{"zq73019"}, "expense:"+posted.Id)
	requireOnly([]string{"ocelot"}, "expense:"+posted.Id)
	requireOnly([]string{"pangolin"}, "expense:"+draft.Id)
	requireOnly([]string{"narwhal"}, "expense:"+noVendor.Id)
	requireOnly([]string{"axolotl"}, "expense:"+noVendorUnposted.Id)
	requireOnly([]string{"capybara"}, "expense:"+voided.Id)

	// A renamed vendor finds its expenses by the new name, with the new name
	// in the title; the old name finds none.
	setField(t, app, ee.summit, "display_name", "Tamsin Networks")
	titles["expense:"+posted.Id] = "Expense " + postedNumber + " · Tamsin Networks"
	titles["expense:"+voided.Id] = "Expense " + voidedNumber + " (void) · Tamsin Networks"
	requireOnly([]string{"tamsin"}, "expense:"+posted.Id, "expense:"+voided.Id)
	requireOnly([]string{"summit"})
}

func paymentRows(rows []search.Row) map[string]search.Row {
	out := map[string]search.Row{}
	for _, r := range rows {
		if strings.HasPrefix(r.ID, "payment:") {
			out[r.ID] = r
		}
	}
	return out
}

// Receive payment spec §3.9: search finds payments, drafts included, by
// number, the customer's name, reference no. and memo. A row opens the payment
// (id payment:<id>, kind payment) and is titled "Payment <n> · <Customer>" or
// "Draft payment · <Customer>".
func TestSearch_FindsPayments(t *testing.T) {
	app := newBooksApp(t)
	registerLedger(app)
	registerSearchIndex(&pocketbase.PocketBase{App: app})
	registerSalesDocGuards(app, invoiceKind)
	registerPaymentGuards(app)
	bindInvoiceHost(t, app)
	pe := paymentEnvOn(t, app)
	actor := pe.users.bookkeeper.Id

	invoice := pe.postedInvoice(t, pe.customer, 30000)
	postedDraft := pe.mkPayment(t, map[string]any{
		"amount": 30000, "reference_no": "zx52741", "memo": "remittance for the quokka retainer",
	})
	mkApplication(t, app, postedDraft, invoice, 0, 30000)
	posted := mustPostPayment(t, app, postedDraft.Id, actor)
	draft := pe.mkPayment(t, map[string]any{"reference_no": "yv80316", "memo": "wombat deposit held"})

	postedNumber := posted.GetString("number")
	if postedNumber == "" {
		t.Fatal("the posted payment has no number")
	}
	titles := map[string]string{
		"payment:" + posted.Id: "Payment " + postedNumber + " · Harborview Dental",
		"payment:" + draft.Id:  "Draft payment · Harborview Dental",
	}

	requireOnly := func(terms []string, ids ...string) {
		t.Helper()
		res, err := searchBooks(app, pe.users.readOnly.Id, search.Query{Include: terms, Limit: 20})
		if err != nil {
			t.Fatal(err)
		}
		rows := paymentRows(res.Rows)
		if len(rows) != len(ids) {
			t.Errorf("%q found payment rows %v, want %d", terms, rows, len(ids))
		}
		for _, id := range ids {
			r, ok := rows[id]
			if !ok {
				t.Errorf("%q did not find %s", terms, id)
				continue
			}
			if r.Title != titles[id] || r.Fields["kind"] != "payment" {
				t.Errorf("%q row %s title %q kind %v, want %q, payment", terms, id, r.Title, r.Fields["kind"], titles[id])
			}
		}
	}

	requireOnly([]string{"harborview", postedNumber}, "payment:"+posted.Id)
	requireOnly([]string{"harborview"}, "payment:"+posted.Id, "payment:"+draft.Id)
	requireOnly([]string{"zx52741"}, "payment:"+posted.Id)
	requireOnly([]string{"quokka"}, "payment:"+posted.Id)
	requireOnly([]string{"yv80316"}, "payment:"+draft.Id)
	requireOnly([]string{"wombat"}, "payment:"+draft.Id)
}

func billPaymentRows(rows []search.Row) map[string]search.Row {
	out := map[string]search.Row{}
	for _, r := range rows {
		if strings.HasPrefix(r.ID, "bill_payment:") {
			out[r.ID] = r
		}
	}
	return out
}

// newBillPaySearchEnv is newBillPayEnv on an app whose search indexes sync.
func newBillPaySearchEnv(t *testing.T) *billPayEnv {
	t.Helper()
	env := newSearchEnv(t)
	registerSalesDocGuards(env.app, billKind)
	registerSalesDocGuards(env.app, expenseKind)
	bindHostsByKey(t, env.app, billKind.HostKey, expenseKind.HostKey)
	registerBillPaymentGuards(env.app)
	enableBatch(t, env.app)
	bp := &billPayEnv{expenseEnv: expenseEnvOn(t, env)}
	bp.payable = mkNumberedAccount(t, bp.app, "Accounts Payable", "2000", "accounts_payable", "accounts_payable")
	return bp
}

// Pay-bills spec §3.11: search finds bill payments by number, Ref no. and the
// vendor's name. A row opens the bill payment (id bill_payment:<id>, kind
// bill_payment) and is titled "Bill payment <n> · <Vendor>". A void bill
// payment stays findable, titled as a void bill is: "Bill payment <n> (void) ·
// <Vendor>".
func TestSearch_FindsBillPayments(t *testing.T) {
	bp := newBillPaySearchEnv(t)
	summitBill := bp.postedBill(t, bp.summit, 30000)
	officeBill := bp.postedBill(t, bp.officeSupply, 12000)

	posted := bp.pay(t, bp.summit, map[string]any{"reference_no": "zq73019"}, payLine{summitBill, 30000})
	voided := bp.pay(t, bp.officeSupply, map[string]any{
		"payment_method": "bank_transfer", "reference_no": "yk40528",
	}, payLine{officeBill, 12000})
	if err := voidBillPaymentAs(bp.app, voided.Id, bp.users.bookkeeper.Id); err != nil {
		t.Fatalf("void bill payment: %v", err)
	}
	voided = reload(t, bp.app, billPaymentsCol, voided.Id)

	postedNumber, voidedNumber := posted.GetString("number"), voided.GetString("number")
	if postedNumber == "" || voidedNumber == "" || voided.GetString("status") != statusVoid {
		t.Fatalf("numbers %q and %q, voided status %q: want two numbered bill payments, one void",
			postedNumber, voidedNumber, voided.GetString("status"))
	}
	titles := map[string]string{
		"bill_payment:" + posted.Id: "Bill payment " + postedNumber + " · Summit IT Services",
		"bill_payment:" + voided.Id: "Bill payment " + voidedNumber + " (void) · Office Supply World",
	}

	requireOnly := func(terms []string, ids ...string) {
		t.Helper()
		res, err := searchBooks(bp.app, bp.users.readOnly.Id, search.Query{Include: terms, Limit: 20})
		if err != nil {
			t.Fatal(err)
		}
		rows := billPaymentRows(res.Rows)
		if len(rows) != len(ids) {
			t.Errorf("%q found bill payment rows %v, want %d", terms, rows, len(ids))
		}
		for _, id := range ids {
			r, ok := rows[id]
			if !ok {
				t.Errorf("%q did not find %s", terms, id)
				continue
			}
			if r.Title != titles[id] || r.Fields["kind"] != "bill_payment" {
				t.Errorf("%q row %s title %q kind %v, want %q, bill_payment", terms, id, r.Title, r.Fields["kind"], titles[id])
			}
		}
	}

	requireOnly([]string{postedNumber}, "bill_payment:"+posted.Id)
	requireOnly([]string{"zq73019"}, "bill_payment:"+posted.Id)
	requireOnly([]string{"summit"}, "bill_payment:"+posted.Id)
	requireOnly([]string{voidedNumber}, "bill_payment:"+voided.Id)
	requireOnly([]string{"yk40528"}, "bill_payment:"+voided.Id)
	requireOnly([]string{"office", "supply"}, "bill_payment:"+voided.Id)
}

// zephyrInTwoBooks saves the vendor "Zephyr Supply" and a draft deposit with a
// Zephyr memo in the default book and in a second book that no one reads by
// default, so a search that does not keep to the readable books finds each
// twice. The vendor is read by the FTS index query, the deposit by the sales
// document query.
func zephyrInTwoBooks(t *testing.T, env *ledgerEnv) *core.Record {
	t.Helper()
	main := defaultBookID(t, env.app)
	other := mkBookWithSettings(t, env.app, "Second Company", "second", "none")
	for _, book := range []string{main, other.Id} {
		mkSearchVendor(t, env, map[string]any{"display_name": "Zephyr Supply", "book": book})
		bank := saveRecord(t, env.app, "books_accounts", map[string]any{
			"book": book, "name": "Deposit Bank", "type": "bank", "detail_type": "checking", "currency": "USD",
		})
		saveRecord(t, env.app, depositsCol, map[string]any{
			"book": book, "date": "2026-05-01", "memo": "Zephyr refund", "deposit_to": bank.Id, "status": statusDraft,
		})
	}
	return other
}

func searchZephyr(t *testing.T, env *ledgerEnv, userID string) []search.Row {
	t.Helper()
	res, err := searchBooks(env.app, userID, search.Query{Include: []string{"zephyr"}, Limit: 10})
	if err != nil {
		t.Fatal(err)
	}
	if res.Total != len(res.Rows) {
		t.Fatalf("total %d, rows %s", res.Total, rowIDs(res.Rows))
	}
	return res.Rows
}

func TestSearch_AReaderOfOneBookFindsOnlyThatBook(t *testing.T) {
	env := newSearchEnv(t)
	zephyrInTwoBooks(t, env)
	rows := searchZephyr(t, env, env.users.readOnly.Id)
	if len(rows) != 2 {
		t.Fatalf("rows %s, want the vendor and the deposit of the book main", rowIDs(rows))
	}
	for _, r := range rows {
		if r.Fields["book"] != "main" {
			t.Errorf("row %s book %v, want main", r.ID, r.Fields["book"])
		}
	}
}

func TestSearch_AReaderOfTwoBooksSeesTheBookName(t *testing.T) {
	env := newSearchEnv(t)
	other := zephyrInTwoBooks(t, env)
	addMember(t, env.app, other.Id, env.users.readOnly, "read_only")
	mainName := reload(t, env.app, "books_books", defaultBookID(t, env.app)).GetString("name")
	rows := searchZephyr(t, env, env.users.readOnly.Id)
	if len(rows) != 4 {
		t.Fatalf("rows %s, want a vendor and a deposit of each book", rowIDs(rows))
	}
	names := map[string]string{"main": mainName, "second": "Second Company"}
	seen := map[string]int{}
	for _, r := range rows {
		slug, _ := r.Fields["book"].(string)
		meta := "Vendor"
		if r.Fields["kind"] == "deposit" {
			meta = "2026-05-01"
		}
		if name, ok := names[slug]; !ok || r.Meta != name+" · "+meta {
			t.Errorf("row %s book %q meta %q, want %q", r.ID, slug, r.Meta, name+" · "+meta)
		}
		seen[slug]++
	}
	if seen["main"] != 2 || seen["second"] != 2 {
		t.Errorf("rows per book %v, want two of each", seen)
	}
}

func TestSearch_AReaderOfOneBookSeesNoBookName(t *testing.T) {
	env := newSearchEnv(t)
	zephyrInTwoBooks(t, env)
	rows := searchZephyr(t, env, env.users.readOnly.Id)
	if len(rows) != 2 {
		t.Fatalf("rows %s, want two", rowIDs(rows))
	}
	for _, r := range rows {
		meta := "Vendor"
		if r.Fields["kind"] == "deposit" {
			meta = "2026-05-01"
		}
		if r.Meta != meta {
			t.Errorf("row %s meta %q, want %q", r.ID, r.Meta, meta)
		}
	}
}
