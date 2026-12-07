package books

import (
	"database/sql"
	"errors"
	"fmt"
	"math"
	"strings"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/dbx"
)

// Refusal texts. tinycld/books/lib/product-messages.ts copies them;
// tests/product-messages.test.ts fails when this wording drifts. The expense
// account's missing and inactive refusals are the shared ones of vendors.go.
const (
	msgProductDuplicateName        = "A product or service named “%s” already exists."
	msgBundleTypeFixed             = "A bundle cannot change type."
	msgBundleOnlyNew               = "Only a new product can be a bundle."
	msgIncomeAccountRequired       = "Choose an income account."
	msgIncomeAccountMissing        = "The income account does not exist."
	msgIncomeAccountInactive       = "The income account is inactive."
	msgIncomeAccountType           = "The income account must be an Income or Other income account."
	msgExpenseAccountRequired      = "Choose an expense account."
	msgProductExpenseAccountLedger = "A product's expense account cannot be Accounts receivable or Accounts payable."
	msgBundleHasNoOwn              = "A bundle has no price, cost or accounts of its own."
	msgItemNeedsBundle             = "Items belong to a bundle."
	msgItemStaysInBundle           = "An item stays in its bundle."
	msgItemProductMissing          = "The product or service does not exist."
	msgItemIsBundle                = "A bundle cannot contain another bundle."
	msgItemInactive                = "“%s” is inactive."
	msgItemQuantity                = "Enter a quantity above 0 with at most 2 decimals."
	msgBundleItemLimit             = "A bundle holds at most 50 items."
	msgProductOnOneBundle          = "This item is in 1 bundle. Take it out of it first, or make it inactive."
	msgProductOnBundles            = "This item is in %d bundles. Take it out of them first, or make it inactive."
)

// tinycld/books/lib/tax-messages.ts copies this refusal;
// tests/tax-messages.test.ts fails when this wording drifts.
const msgBundleNotTaxable = "A bundle has no tax setting of its own; each item in it has one."

// maxBundleItems is the most rows one bundle holds.
const maxBundleItems = 50

// productReference is a table whose rows name a product. A product that any
// row names cannot be deleted: message says why, given the count of distinct
// values of the distinct column among those rows.
type productReference struct {
	collection, field, distinct string
	message                     func(count int) string
}

// productReferences are the tables that hold a product. Later units (invoice,
// sales receipt, bill, expense and others) append their line tables here, so
// a product on any of those lines cannot be deleted either.
var productReferences = []productReference{
	{collection: "books_bundle_items", field: "product", distinct: "bundle", message: productOnBundlesMessage},
	{collection: "books_invoice_lines", field: "product", distinct: "invoice", message: productOnInvoicesMessage},
	{collection: "books_sales_receipt_lines", field: "product", distinct: "sales_receipt", message: productOnSalesReceiptsMessage},
	{collection: "books_credit_memo_lines", field: "product", distinct: "credit_memo", message: productOnCreditMemosMessage},
	{collection: "books_refund_receipt_lines", field: "product", distinct: "refund_receipt", message: productOnRefundReceiptsMessage},
	{collection: "books_estimate_lines", field: "product", distinct: "estimate", message: productOnEstimatesMessage},
	{collection: billLinesCollection, field: "product", distinct: "bill", message: productOnBillsMessage},
	{collection: expenseLinesCollection, field: "product", distinct: "expense", message: productOnExpensesMessage},
	{collection: vendorCreditLinesCollection, field: "product", distinct: "vendor_credit", message: productOnVendorCreditsMessage},
	{collection: inventoryAdjustmentLinesCollection, field: "product", distinct: "adjustment", message: productOnAdjustmentsMessage},
	{collection: purchaseOrderLinesCollection, field: "product", distinct: "purchase_order", message: productOnPurchaseOrdersMessage},
	{collection: binTransfersCollection, field: "product", distinct: "id", message: productOnBinTransfersMessage},
}

// The delete refusals of a product on invoice lines, counted by invoice, on
// sales receipt lines, counted by sales receipt, on credit memo lines, counted
// by credit memo, on refund receipt lines, counted by refund receipt, on
// estimate lines, counted by estimate, on bill lines, counted by bill, on
// expense lines, counted by expense, on vendor credit lines, counted by
// vendor credit, on inventory adjustment lines, counted by adjustment, and on
// purchase order lines, counted by purchase order.
const (
	msgProductOnOneVendorCredit  = "This product or service is on 1 vendor credit. Make it inactive instead."
	msgProductOnVendorCredits    = "This product or service is on %d vendor credits. Make it inactive instead."
	msgProductOnOneBill          = "This product or service is on 1 bill. Make it inactive instead."
	msgProductOnBills            = "This product or service is on %d bills. Make it inactive instead."
	msgProductOnOneExpense       = "This product or service is on 1 expense. Make it inactive instead."
	msgProductOnExpenses         = "This product or service is on %d expenses. Make it inactive instead."
	msgProductOnOneInvoice       = "This product or service is on 1 invoice. Make it inactive instead."
	msgProductOnInvoices         = "This product or service is on %d invoices. Make it inactive instead."
	msgProductOnOneSalesReceipt  = "This product or service is on 1 sales receipt. Make it inactive instead."
	msgProductOnSalesReceipts    = "This product or service is on %d sales receipts. Make it inactive instead."
	msgProductOnOneCreditMemo    = "This product or service is on 1 credit memo. Make it inactive instead."
	msgProductOnCreditMemos      = "This product or service is on %d credit memos. Make it inactive instead."
	msgProductOnOneRefundReceipt = "This product or service is on 1 refund receipt. Make it inactive instead."
	msgProductOnRefundReceipts   = "This product or service is on %d refund receipts. Make it inactive instead."
	msgProductOnOneEstimate      = "This product or service is on 1 estimate. Make it inactive instead."
	msgProductOnEstimates        = "This product or service is on %d estimates. Make it inactive instead."
	msgProductOnOnePurchaseOrder = "This product or service is on 1 purchase order. Make it inactive instead."
	msgProductOnPurchaseOrders   = "This product or service is on %d purchase orders. Make it inactive instead."
)

// The product and bundle row guards read other products and the accounts
// inside serialized, so no other write can commit between the check and the
// write it allows; the delete hook counts the rows that name the product the
// same way.
func registerProductGuards(app core.App) {
	bindSerializedGuardThen(app, "books_products", validateProduct, func(tx core.App, r *core.Record) error {
		// A new item's opening stock and its default bin's row post after the
		// item's own write: the adjustment's line, its stock moves and the bin
		// stock row name the item's row.
		if !isInventoryProduct(r) {
			return nil
		}
		if err := keepDefaultBinRow(tx, r); err != nil {
			return err
		}
		if !openingChanged(nil, r) {
			return nil
		}
		return syncOpeningStock(tx, r)
	})
	app.OnRecordCreateRequest("books_products").BindFunc(stampProductActor)
	app.OnRecordUpdateRequest("books_products").BindFunc(stampProductActor)
	bindSerializedGuard(app, "books_bundle_items", validateBundleItem)
	app.OnRecordDelete("books_products").BindFunc(func(e *core.RecordEvent) error {
		return serialized(e, func(tx core.App) error {
			return checkProductDelete(tx, e.Record)
		})
	})
}

// validateProduct stores the name trimmed, then checks the type change, the
// bundle's empty own columns or the item's accounts, the code
// (record_codes.go) and the name among all products. stored is the record before an update, nil on a create.
func validateProduct(app core.App, stored, r *core.Record) error {
	name := strings.TrimSpace(r.GetString("name"))
	r.Set("name", name)
	// sort_key belongs to the guard too, set before any early return.
	r.Set("sort_key", sortName(name))
	kind := r.GetString("type")
	if stored != nil {
		was := stored.GetString("type")
		// The Inventory checks come first: an item that turns into a bundle
		// reads that it cannot change type, not that bundles are new only.
		if was == "inventory" && kind != "inventory" {
			return refuseField("type", msgInventoryTypeFixed)
		}
		if was != "inventory" && kind == "inventory" {
			return refuseField("type", msgInventoryOnlyNew)
		}
		if was == "bundle" && kind != "bundle" {
			return refuseField("type", msgBundleTypeFixed)
		}
		if was != "bundle" && kind == "bundle" {
			return refuseField("type", msgBundleOnlyNew)
		}
	}
	if err := checkStockTotalsKept(app, stored, r); err != nil {
		return err
	}
	if err := checkLowStockKept(app, stored, r); err != nil {
		return err
	}
	// Books' own write of the quantity on purchase orders skips the other
	// checks, and checkOnPOWrite refuses it when it changes anything else
	// (purchase_order_receipts.go).
	if isOnPOWrite(app, stored, r) {
		return checkOnPOWrite(stored, r)
	}
	if err := checkOnPOKept(stored, r); err != nil {
		return err
	}
	// A change of the reorder point changes the answer with no stock move.
	r.Set("low_stock", isLowStock(r.GetFloat("reorder_point"), r.GetFloat("quantity_on_hand")))
	if err := validateDefaultBin(app, stored, r); err != nil {
		return err
	}
	if kind == "inventory" {
		if err := validateInventoryItem(app, stored, r); err != nil {
			return err
		}
	} else if hasStockFields(r) {
		return refuse(msgStockFieldsInventory)
	}
	if err := stampCurrency(app, r); err != nil {
		return err
	}
	if kind == "bundle" {
		// A bundle's lines take their taxability from each item.
		if r.GetBool("taxable") {
			return refuseField("taxable", msgBundleNotTaxable)
		}
		if bundleHasOwn(r) {
			return refuse(msgBundleHasNoOwn)
		}
	} else if err := validateProductAccounts(app, stored, r); err != nil {
		return err
	}
	if err := validateRecordCode(app, productCode, stored, r); err != nil {
		return err
	}
	// name_key belongs to the guard: it overwrites whatever the request sent.
	key := nameKey(name)
	r.Set("name_key", key)
	if stored == nil || stored.GetString("name_key") != key {
		taken, err := nameKeyTaken(app, "books_products", key, r.Id, dbx.HashExp{bookField: r.GetString(bookField)})
		if err != nil {
			return fmt.Errorf("books: look up product names: %w", err)
		}
		if taken {
			return refuseField("name", msgProductDuplicateName, name)
		}
	}
	// A changed default bin gets its row at 0 (a new item's is written after
	// its create); the old bin's row stays as it is.
	if stored != nil && isInventoryProduct(r) && stored.GetString("default_bin") != r.GetString("default_bin") {
		if err := keepDefaultBinRow(app, r); err != nil {
			return err
		}
	}
	// Last, when nothing else refuses the write: a stored item's changed cost
	// re-costs what it priced, and its changed opening stock posts (a new
	// item's posts after its create). The store's own write of the item's
	// totals does neither. The new cost is stored before the opening stock
	// replays, so a write that changes both re-costs a document once.
	if stored == nil || !isInventoryProduct(r) || hasTxMark(app, markStockWrite, r.Id) {
		return nil
	}
	costChanged := stored.GetInt("cost") != r.GetInt("cost")
	if costChanged {
		if err := storeItemCost(app, stored, r); err != nil {
			return err
		}
	}
	if openingChanged(stored, r) {
		if err := syncOpeningStock(app, r); err != nil {
			return err
		}
	}
	if costChanged {
		return recostForCost(app, r)
	}
	return nil
}

// bundleHasOwn reports whether a bundle carries a column only an item has: a
// bundle's price, cost and accounts are its items'.
func bundleHasOwn(r *core.Record) bool {
	return r.GetFloat("price") != 0 ||
		r.GetFloat("cost") != 0 ||
		r.GetString("income_account") != "" ||
		r.GetString("expense_account") != "" ||
		r.GetString("purchase_description") != "" ||
		r.GetBool("purchases")
}

// validateProductAccounts checks a Service or Non-inventory item's income
// account and, while purchasing is on, its expense account. Each account is
// checked only when the write changes it, or for the expense account when the
// write turns purchasing on: a product keeps an account that became inactive
// after it was saved. While purchasing is off the purchase fields are kept and
// not checked.
func validateProductAccounts(app core.App, stored, r *core.Record) error {
	income := r.GetString("income_account")
	if income == "" {
		return refuseField("income_account", msgIncomeAccountRequired)
	}
	if stored == nil || stored.GetString("income_account") != income {
		account, err := app.FindRecordById("books_accounts", income)
		if errors.Is(err, sql.ErrNoRows) {
			return refuseField("income_account", msgIncomeAccountMissing)
		}
		if err != nil {
			return fmt.Errorf("books: read the income account: %w", err)
		}
		if account.GetBool("inactive") {
			return refuseField("income_account", msgIncomeAccountInactive)
		}
		switch account.GetString("type") {
		case "income", "other_income":
		default:
			return refuseField("income_account", msgIncomeAccountType)
		}
	}
	if !r.GetBool("purchases") {
		return nil
	}
	if r.GetString("expense_account") == "" {
		return refuseField("expense_account", msgExpenseAccountRequired)
	}
	// The account is not checked while purchasing is off, so turning purchasing
	// on checks it as if it were new, even when its id did not change.
	if stored != nil && !stored.GetBool("purchases") {
		stored = nil
	}
	return validateExpenseAccount(app, stored, r, msgProductExpenseAccountLedger)
}

// validateBundleItem checks a bundle row: its bundle is a bundle and never
// changes, its product exists, is not a bundle and is active when the row is
// created or its product changes (a bundle keeps a row whose product became
// inactive afterwards), the quantity, and the bundle's row limit. stored is
// the record before an update, nil on a create.
func validateBundleItem(app core.App, stored, r *core.Record) error {
	bundleID := r.GetString("bundle")
	if stored != nil && stored.GetString("bundle") != bundleID {
		return refuseField("bundle", msgItemStaysInBundle)
	}
	bundle, err := app.FindRecordById("books_products", bundleID)
	if errors.Is(err, sql.ErrNoRows) {
		return refuseField("bundle", msgItemNeedsBundle)
	}
	if err != nil {
		return fmt.Errorf("books: read the bundle: %w", err)
	}
	if bundle.GetString("type") != "bundle" {
		return refuseField("bundle", msgItemNeedsBundle)
	}
	productID := r.GetString("product")
	product, err := app.FindRecordById("books_products", productID)
	if errors.Is(err, sql.ErrNoRows) {
		return refuseField("product", msgItemProductMissing)
	}
	if err != nil {
		return fmt.Errorf("books: read the bundle item's product: %w", err)
	}
	if product.GetString("type") == "bundle" {
		return refuseField("product", msgItemIsBundle)
	}
	productChanged := stored == nil || stored.GetString("product") != productID
	if product.GetBool("inactive") && productChanged {
		return refuseField("product", msgItemInactive, product.GetString("name"))
	}
	// At most 2 decimals: the tolerance absorbs float64's error on q * 100,
	// which grows with q (131072.02 * 100 is off by more than 1e-9), while a
	// real third decimal is off by 0.1 or more.
	q := r.GetFloat("quantity")
	if q <= 0 || q > 1000000 || math.Abs(q*100-math.Round(q*100)) > 1e-6 {
		return refuseField("quantity", msgItemQuantity)
	}
	if stored == nil {
		n, err := app.CountRecords("books_bundle_items", dbx.HashExp{"bundle": bundleID})
		if err != nil {
			return fmt.Errorf("books: count the bundle's items: %w", err)
		}
		if n >= maxBundleItems {
			return refuse(msgBundleItemLimit)
		}
	}
	return nil
}

// checkProductDelete refuses deleting a product that a row of any
// productReferences table names. A bundle's own rows are not references to
// it: they name it in bundle, and the cascade deletes them with it.
func checkProductDelete(app core.App, r *core.Record) error {
	for _, ref := range productReferences {
		var n int
		err := app.DB().
			Select("COUNT(DISTINCT [[" + ref.distinct + "]])").
			From(ref.collection).
			Where(dbx.HashExp{ref.field: r.Id}).
			Row(&n)
		if err != nil {
			return fmt.Errorf("books: count the %s that hold the product: %w", ref.collection, err)
		}
		if n > 0 {
			return refuse("%s", ref.message(n))
		}
	}
	return nil
}

// productOnBundlesMessage is the delete refusal for a product on count
// distinct bundles.
func productOnBundlesMessage(count int) string {
	if count == 1 {
		return msgProductOnOneBundle
	}
	return fmt.Sprintf(msgProductOnBundles, count)
}

// productOnInvoicesMessage is the delete refusal for a product on the lines of
// count distinct invoices, draft or posted.
func productOnInvoicesMessage(count int) string {
	if count == 1 {
		return msgProductOnOneInvoice
	}
	return fmt.Sprintf(msgProductOnInvoices, count)
}

func productOnSalesReceiptsMessage(count int) string {
	if count == 1 {
		return msgProductOnOneSalesReceipt
	}
	return fmt.Sprintf(msgProductOnSalesReceipts, count)
}

func productOnCreditMemosMessage(count int) string {
	if count == 1 {
		return msgProductOnOneCreditMemo
	}
	return fmt.Sprintf(msgProductOnCreditMemos, count)
}

func productOnRefundReceiptsMessage(count int) string {
	if count == 1 {
		return msgProductOnOneRefundReceipt
	}
	return fmt.Sprintf(msgProductOnRefundReceipts, count)
}

func productOnEstimatesMessage(count int) string {
	if count == 1 {
		return msgProductOnOneEstimate
	}
	return fmt.Sprintf(msgProductOnEstimates, count)
}

// productOnPurchaseOrdersMessage counts purchase orders, open or closed, not
// their product lines.
func productOnPurchaseOrdersMessage(count int) string {
	if count == 1 {
		return msgProductOnOnePurchaseOrder
	}
	return fmt.Sprintf(msgProductOnPurchaseOrders, count)
}

// The delete refusals of an item that was moved between bin locations: a move
// between bins cannot be deleted, so the item stays.
const (
	msgProductOnOneBinTransfer = "This product or service is on 1 move between bin locations. Make it inactive instead."
	msgProductOnBinTransfers   = "This product or service is on %d moves between bin locations. Make it inactive instead."
)

// productOnBinTransfersMessage counts the moves between bins of the item.
func productOnBinTransfersMessage(count int) string {
	if count == 1 {
		return msgProductOnOneBinTransfer
	}
	return fmt.Sprintf(msgProductOnBinTransfers, count)
}

// productOnBillsMessage counts bills, draft, posted or void, not their
// product lines.
func productOnBillsMessage(count int) string {
	if count == 1 {
		return msgProductOnOneBill
	}
	return fmt.Sprintf(msgProductOnBills, count)
}

// productOnExpensesMessage counts expenses, draft, posted or void, not their
// product lines.
func productOnExpensesMessage(count int) string {
	if count == 1 {
		return msgProductOnOneExpense
	}
	return fmt.Sprintf(msgProductOnExpenses, count)
}

// productOnVendorCreditsMessage counts vendor credits, draft, posted or void,
// not their product lines.
func productOnVendorCreditsMessage(count int) string {
	if count == 1 {
		return msgProductOnOneVendorCredit
	}
	return fmt.Sprintf(msgProductOnVendorCredits, count)
}

// productTypeLabel is a product type as a person reads it; an unknown type
// has no label.
func productTypeLabel(t string) string {
	switch t {
	case "service":
		return "Service"
	case "non_inventory":
		return "Non-inventory"
	case "bundle":
		return "Bundle"
	case "inventory":
		return "Inventory"
	}
	return ""
}
