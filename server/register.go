package books

import (
	"slices"

	"ganigeorgiev.com/pocketbase/pocketbase"
	"ganigeorgiev.com/pocketbase/pocketbase/core"

	"tinycld.org/core/changesignal"
	"tinycld.org/core/oauth"
	"tinycld.org/core/quota"
	"tinycld.org/core/reports"
	"tinycld.org/core/search"
)

// Register wires the Books server. Core's generator calls it once from
// server/package_extensions.go; it is the only place the parts below are
// bound, so each hook and each route exist once (registrations_test.go pins
// that against the parts bound by hand).
//
// Authorization is rule-first: the collection rules (pb-migrations) decide
// who may read and write, by Books access level. The Go here adds what a rule
// cannot express: posting validation, immutability, numbering, balance rows
// and reversals, and the custom routes: the balance rebuild (balances.go), the
// PDF routes (pdf_routes.go), the statement preview and send
// (statement_routes.go), and the document send (document_send.go). Core learns what Books
// provides through its registries and never names Books.
func Register(app *pocketbase.PocketBase) {
	// First, so every later Books hook reads a filled book.
	registerBookScope(app)
	registerBookLifecycle(app)
	registerLedger(app)
	registerSalesDocGuards(app, invoiceKind)
	registerSalesDocGuards(app, salesReceiptKind)
	registerSalesDocGuards(app, estimateKind)
	registerSalesDocGuards(app, creditMemoKind)
	registerSalesDocGuards(app, billKind)
	registerSalesDocGuards(app, expenseKind)
	registerSalesDocGuards(app, vendorCreditKind)
	registerSalesDocGuards(app, refundReceiptKind)
	registerSalesDocGuards(app, purchaseOrderKind)
	registerPaymentGuards(app)
	registerBillPaymentGuards(app)
	registerVendorCreditApplications(app)
	registerCreditMemoApplications(app)
	registerVendorRefundGuards(app)
	registerWriteOffGuards(app)
	registerDepositGuards(app)
	registerInventoryAdjustmentGuards(app)
	registerBinGuards(app)
	registerPartyBalances()
	registerDashboardViews()
	registerEstimateResponses(app)
	registerDemoReset()
	// Declare the public views' source tables so CheckViews and the change
	// signals for signed-in clients know them. The signed-out customer page
	// gets no signal; it re-reads on foreground, network back or reload.
	changesignal.RegisterView("books_estimate_public", "books_estimates", "books_customers", "books_settings")
	// The level view reads the user's org role, their core access, their
	// Books admin grant, each book's default level and the user's membership
	// of it, so an open app sees a changed level with no reload.
	changesignal.RegisterView("books_access", "users", "org_pkg_access", "books_admins", "books_books",
		"books_book_members")
	changesignal.RegisterView(invoicePublicCollection, "books_invoices", "books_customers", "books_settings",
		creditMemoApplicationsCollection)
	// The audit log view reads core's audit rows, the actor's name from users,
	// a line row's document from the live line, and a row's book from the
	// live record of any scoped collection (else from audit rows: the
	// record's delete snapshot, or the first book in books_books for a row
	// from before books were split), so a write to any of them can change its
	// rows.
	changesignal.RegisterView("books_audit_log", auditLogSources()...)
	// The sale-lines view reads the refund lines and, for the payout filter,
	// their refund's credit_memo.
	changesignal.RegisterView("books_refund_receipt_sale_lines", "books_refund_receipt_lines", "books_refund_receipts")
	// The match suggestions read the bank transactions with their connection,
	// the journal lines with their entry, and the matched lines.
	changesignal.RegisterView("books_bank_match_suggestions", "books_bank_transactions", "books_journal_lines",
		"books_journal_entries", "books_bank_match_lines", "books_bank_connections")
	// The reconcile lines read the journal lines with their account, entry and
	// party, the cleared rows, and the matched lines.
	changesignal.RegisterView(reconcileLinesView, "books_journal_lines", "books_journal_entries", "books_accounts",
		"books_customers", "books_vendors", reconciliationLinesCollection, reconciliationsCollection,
		bankMatchLinesCollection)
	// The reconciled lines read the cleared rows with their finished
	// reconciliation, journal line and entry, and the line's party.
	changesignal.RegisterView(reconciledLinesView, reconciliationLinesCollection, reconciliationsCollection,
		"books_journal_lines", "books_journal_entries", "books_customers", "books_vendors")
	// The undeposited items read the journal lines with their entry and account,
	// the posted deposit items, and each source document's payment method and
	// reference no.
	changesignal.RegisterView("books_undeposited_items", "books_journal_lines", "books_journal_entries", "books_accounts",
		"books_deposit_items", "books_payments", "books_sales_receipts", "books_vendor_refunds", "books_refund_receipts")
	for _, s := range reportSources() {
		reports.RegisterSource(s)
	}
	reports.RegisterShipped(trialBalanceShipped())
	reports.RegisterShipped(generalLedgerShipped())
	reports.RegisterShipped(balanceSheetShipped())
	reports.RegisterShipped(journalShipped())
	reports.RegisterShipped(profitAndLossShipped())
	reports.RegisterShipped(profitAndLossByMonthShipped())
	reports.RegisterShipped(transactionDetailShipped())
	reports.RegisterShipped(salesTaxLiabilityShipped())
	reports.RegisterShipped(customerBalanceShipped())
	reports.RegisterShipped(arAgingShipped())
	reports.RegisterShipped(apAgingShipped())
	reports.RegisterShipped(vendorBalanceShipped())
	reports.RegisterShipped(expensesByVendorShipped())
	reports.RegisterShipped(openPurchaseOrdersReport())
	reports.RegisterShipped(stockStatusReport())
	// The Detail first: the Summary's Asset value drills into it.
	reports.RegisterShipped(inventoryValuationDetailReport())
	reports.RegisterShipped(inventoryValuationSummaryReport())
	reports.RegisterShipped(form1099Shipped())
	reports.RegisterShipped(salesByCustomerShipped())
	reports.RegisterShipped(salesByProductShipped())
	reports.RegisterShipped(auditLogShipped())
	reports.RegisterShipped(statementBalanceForwardShipped())
	reports.RegisterShipped(statementOpenItemsShipped())
	reports.RegisterShipped(reconciliationReportShipped())
	registerReportShares(app)
	registerAudit(app)
	oauth.RegisterPackage(oauthPackage())
	registerSearchIndex(app)
	search.RegisterSources(searchSource())
	quota.RegisterSources(quotaSources()...)
	registerOffboard()
	registerAutoReverseSweep(app)
	registerReversalItemRepair(app)
	registerStatementGuards(app)
	registerReconcile(app)
	app.OnServe().BindFunc(func(e *core.ServeEvent) error {
		bindBalanceRoutes(e)
		bindPDFRoutes(e)
		bindStatementRoutes(e)
		bindDocumentSendRoutes(e)
		return e.Next()
	})
}

// auditLogSources are the tables the books_audit_log view reads, sorted and
// without repeats (every line collection is also a scoped one). A membership
// row gives its audit rows their book (2100000062).
func auditLogSources() []string {
	sources := append([]string{"audit_logs", "users", "books_books", "books_book_members"}, auditLineCollections()...)
	sources = append(sources, bookScopedCollections...)
	slices.Sort(sources)
	return slices.Compact(sources)
}
