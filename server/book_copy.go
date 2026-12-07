package books

import (
	"fmt"
	"slices"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/dbx"
)

// Kinds a new book may copy from another (books_books.copy_kinds).
const (
	copyAccounts = "accounts"
	copyProducts = "products"
	copyTaxRates = "tax_rates"
)

// copyNever are the fields a copy never takes from its source row: the
// record's identity, its book and its timestamps.
var copyNever = map[string]bool{"id": true, bookField: true, "created": true, "updated": true}

// productStockReset are the products fields a copy starts at zero: stock is
// not copied (opening stock would post an inventory adjustment in the new
// book), and the vendor and the bin are rows of the source book.
var productStockReset = map[string]any{
	"preferred_vendor": "",
	"default_bin":      "",
	"opening_quantity": 0,
	"opening_value":    0,
	"opening_date":     "",
	"quantity_on_hand": 0,
	"stock_value":      0,
	"quantity_on_po":   0,
	"low_stock":        false,
}

// bookCopier copies rows of one book into another. ids maps each source row
// id to its copy's, for every collection, so a relation is remapped by
// looking its value up. inactive are the copies whose source is inactive: each
// is saved active first, so the rows that name it pass the guards that refuse
// a new link to an inactive row, and made inactive after all are saved.
type bookCopier struct {
	tx       core.App
	from, to string
	ids      map[string]string
	inactive []*core.Record
}

// copyBook copies the kinds of rows asked for from book from into book to.
// Products and tax agencies name accounts, so any kind copies the chart of
// accounts. Each row is saved with tx.Save, so every guard (names, codes,
// currency, book scope) runs on it, and every relation it holds names a copy
// in book to.
func copyBook(tx core.App, from, to string, kinds []string) error {
	if len(kinds) == 0 {
		return nil
	}
	c := &bookCopier{tx: tx, from: from, to: to, ids: map[string]string{}}
	if err := c.accounts(); err != nil {
		return err
	}
	if slices.Contains(kinds, copyTaxRates) {
		if err := c.taxRates(); err != nil {
			return err
		}
	}
	if slices.Contains(kinds, copyProducts) {
		if err := c.products(); err != nil {
			return err
		}
	}
	return c.deactivate()
}

// accounts copies the chart parents first, so each copy's parent is already
// saved in the new book.
func (c *bookCopier) accounts() error {
	rows, err := c.sourceRows("books_accounts")
	if err != nil {
		return err
	}
	parentOf := make(map[string]string, len(rows))
	for _, r := range rows {
		parentOf[r.Id] = r.GetString("parent")
	}
	depth := func(id string) int {
		d := 0
		// Bounded: a broken chain stored past the guards cannot loop.
		for p := parentOf[id]; p != "" && d <= len(rows); p = parentOf[p] {
			d++
		}
		return d
	}
	slices.SortStableFunc(rows, func(a, b *core.Record) int { return depth(a.Id) - depth(b.Id) })
	for _, r := range rows {
		if _, err := c.copyRow(r, []string{"parent"}, map[string]any{"currency": ""}); err != nil {
			return err
		}
	}
	return nil
}

// taxRates copies the agencies, then the single rates, then the groups, so a
// group's rates are copies already saved.
func (c *bookCopier) taxRates() error {
	agencies, err := c.sourceRows("books_tax_agencies")
	if err != nil {
		return err
	}
	for _, r := range agencies {
		if _, err := c.copyRow(r, []string{"account"}, nil); err != nil {
			return err
		}
	}
	rates, err := c.sourceRows("books_tax_rates")
	if err != nil {
		return err
	}
	for _, kind := range []string{"rate", "group"} {
		for _, r := range rates {
			if r.GetString("type") != kind {
				continue
			}
			if _, err := c.copyRow(r, []string{"agency", "components"}, nil); err != nil {
				return err
			}
		}
	}
	return nil
}

// products copies the products, then each bundle's rows.
func (c *bookCopier) products() error {
	products, err := c.sourceRows("books_products")
	if err != nil {
		return err
	}
	reset := map[string]any{"currency": ""}
	for k, v := range productStockReset {
		reset[k] = v
	}
	for _, r := range products {
		if _, err := c.copyRow(r, []string{"income_account", "expense_account", "asset_account"}, reset); err != nil {
			return err
		}
	}
	items, err := c.sourceRows("books_bundle_items")
	if err != nil {
		return err
	}
	for _, r := range items {
		if _, err := c.copyRow(r, []string{"bundle", "product"}, nil); err != nil {
			return err
		}
	}
	return nil
}

// sourceRows are the rows of collection in the source book, in id order so a
// copy runs the same way each time.
func (c *bookCopier) sourceRows(collection string) ([]*core.Record, error) {
	rows, err := c.tx.FindRecordsByFilter(collection, "book = {:b}", "id", 0, 0, dbx.Params{"b": c.from})
	if err != nil {
		return nil, fmt.Errorf("books: read %s of the book to copy: %w", collection, err)
	}
	return rows, nil
}

// copyRow saves a copy of src in the new book: every field but copyNever,
// with the relations in remap pointing at the copies, and set applied last.
// A relation to a row that was not copied is left empty, for the guards to
// refuse when it is required.
func (c *bookCopier) copyRow(src *core.Record, remap []string, set map[string]any) (*core.Record, error) {
	col := src.Collection()
	r := core.NewRecord(col)
	for _, f := range col.Fields {
		if copyNever[f.GetName()] {
			continue
		}
		r.Set(f.GetName(), src.Get(f.GetName()))
	}
	for _, field := range remap {
		ids := src.GetStringSlice(field)
		mapped := make([]string, 0, len(ids))
		for _, id := range ids {
			if to, ok := c.ids[id]; ok {
				mapped = append(mapped, to)
			}
		}
		r.Set(field, mapped)
	}
	for field, value := range set {
		r.Set(field, value)
	}
	r.Set(bookField, c.to)
	wasInactive := r.GetBool("inactive")
	if wasInactive {
		r.Set("inactive", false)
	}
	if err := c.tx.Save(r); err != nil {
		return nil, fmt.Errorf("books: copy %s %q: %w", col.Name, src.Id, err)
	}
	c.ids[src.Id] = r.Id
	if wasInactive {
		c.inactive = append(c.inactive, r)
	}
	return r, nil
}

// deactivate makes the copies of inactive rows inactive again, the rows that
// name others first: a guard refuses to make a row inactive while an active
// row names it (an account's sub-account, an agency's rate, a group's rate).
func (c *bookCopier) deactivate() error {
	for i := len(c.inactive) - 1; i >= 0; i-- {
		r, err := c.tx.FindRecordById(c.inactive[i].Collection(), c.inactive[i].Id)
		if err != nil {
			return err
		}
		r.Set("inactive", true)
		if err := c.tx.Save(r); err != nil {
			return fmt.Errorf("books: copy the inactive %s %q: %w", r.Collection().Name, r.GetString("name"), err)
		}
	}
	return nil
}
