package books

// bookScopedCollections are the Books base collections whose rows belong to
// one book. Migration 2100000054 adds the book field to exactly these, and
// TestBookSchema_EveryBaseCollectionHasBook keeps the two in step. A new
// Books collection goes in both places.
var bookScopedCollections = []string{
	"books_account_balances", "books_accounts", "books_attachments",
	"books_bank_categorizations", "books_bank_connections", "books_bank_file_contents",
	"books_bank_files", "books_bank_imports", "books_bank_match_lines", "books_bank_matches",
	"books_bank_transactions", "books_bill_lines", "books_bill_payment_lines",
	"books_bill_payments", "books_bills", "books_bin_stock", "books_bin_transfers",
	"books_bins", "books_bundle_items", "books_cash_basis_balances", "books_cash_basis_lines",
	"books_cash_basis_tax_lines", "books_close_overrides", "books_credit_memo_applications",
	"books_credit_memo_lines", "books_credit_memo_tax_lines", "books_credit_memos",
	"books_customers", "books_deposit_items", "books_deposit_lines", "books_deposits",
	"books_doc_sequences", "books_document_sends", "books_estimate_lines",
	"books_estimate_responses", "books_estimates", "books_expense_lines", "books_expenses",
	"books_inventory_adjustment_lines", "books_inventory_adjustments", "books_invoice_lines",
	"books_invoice_tax_lines", "books_invoices", "books_journal_entries", "books_journal_lines",
	"books_party_contacts", "books_payable_items", "books_payment_applications",
	"books_payments", "books_products", "books_purchase_order_lines", "books_purchase_orders",
	"books_receivable_items", "books_reconciliation_lines", "books_reconciliations",
	"books_refund_receipt_credits", "books_refund_receipt_lines", "books_refund_receipt_tax_lines",
	"books_refund_receipts", "books_sales_receipt_lines", "books_sales_receipt_tax_lines",
	"books_sales_receipts", "books_settings", "books_sidebar_shortcuts", "books_statements",
	"books_stock_layers", "books_stock_moves", "books_tax_agencies", "books_tax_rates",
	"books_vendor_credit_applications", "books_vendor_credit_lines", "books_vendor_credits",
	"books_vendor_refund_lines", "books_vendor_refunds", "books_vendors", "books_write_offs",
}

var bookScopedSet = func() map[string]bool {
	m := make(map[string]bool, len(bookScopedCollections))
	for _, n := range bookScopedCollections {
		m[n] = true
	}
	return m
}()

func isBookScoped(name string) bool { return bookScopedSet[name] }
