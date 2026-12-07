/// <reference path="../../tinycld/server/pb_data/types.d.ts" />
// Every Books view but the two public views gets a book column.
//
// 2100000056 makes each view's rules match the caller's books_access row of
// the row's book, so every view must say which book a row is in. A grouped view
// groups by book as well, so two books never share a total row; its id gains
// the book where the group key alone could repeat across books. The public
// views read the branding of the document's own book, not the fixed settings
// row. They show no book column: their rules read the share token, not a book,
// and a signed-out reader gets only what the page shows. A response that the
// public page sends takes the book of the estimate it answers (server/book_scope.go).
//
// Each query below is the view's current query, copied from the migration that
// last set it, with only the book added. The previous query is the down value.
// A migration cannot import another, so the queries are repeated here.

// 2100000026 BOTH_PARTIES.
const PARTY_BALANCES_OLD =
    "SELECT (CASE WHEN l.customer != '' THEN l.customer ELSE l.vendor END) AS id, l.customer AS customer, l.vendor AS vendor, CAST(SUM(CASE WHEN a.type = 'accounts_receivable' THEN l.debit - l.credit ELSE l.credit - l.debit END) AS INTEGER) AS balance FROM books_journal_lines l JOIN books_accounts a ON a.id = l.account WHERE l.posted = TRUE AND ((a.type = 'accounts_receivable' AND l.customer != '') OR (a.type = 'accounts_payable' AND l.vendor != '')) GROUP BY l.customer, l.vendor"
const PARTY_BALANCES_NEW =
    "SELECT (CASE WHEN l.customer != '' THEN l.customer ELSE l.vendor END) AS id, l.book AS book, l.customer AS customer, l.vendor AS vendor, CAST(SUM(CASE WHEN a.type = 'accounts_receivable' THEN l.debit - l.credit ELSE l.credit - l.debit END) AS INTEGER) AS balance FROM books_journal_lines l JOIN books_accounts a ON a.id = l.account WHERE l.posted = TRUE AND ((a.type = 'accounts_receivable' AND l.customer != '') OR (a.type = 'accounts_payable' AND l.vendor != '')) GROUP BY l.book, l.customer, l.vendor"

// 2100000041.
const INVOICE_DUE_TOTALS_OLD =
    "SELECT i.due_date AS id, i.due_date AS due_date, CAST(SUM(i.balance) AS INTEGER) AS balance, COUNT(i.id) AS count FROM books_invoices i WHERE i.status = 'posted' AND i.balance > 0 GROUP BY i.due_date"
const INVOICE_DUE_TOTALS_NEW =
    "SELECT (i.book || i.due_date) AS id, i.book AS book, i.due_date AS due_date, CAST(SUM(i.balance) AS INTEGER) AS balance, COUNT(i.id) AS count FROM books_invoices i WHERE i.status = 'posted' AND i.balance > 0 GROUP BY i.book, i.due_date"
const PAYMENT_DAY_TOTALS_OLD =
    "SELECT p.date AS id, p.date AS date, CAST(SUM(p.amount) AS INTEGER) AS amount, COUNT(p.id) AS count FROM books_payments p WHERE p.status = 'posted' GROUP BY p.date"
const PAYMENT_DAY_TOTALS_NEW =
    "SELECT (p.book || p.date) AS id, p.book AS book, p.date AS date, CAST(SUM(p.amount) AS INTEGER) AS amount, COUNT(p.id) AS count FROM books_payments p WHERE p.status = 'posted' GROUP BY p.book, p.date"

// 2100000045 LINES_VIEW.
const RECONCILE_LINES_OLD = `SELECT l.id AS id, l.id AS line, l.account AS account, l.entry AS entry, l.date AS date,
       l.debit AS debit, l.credit AS credit,
       CAST(CASE WHEN l.memo != '' THEN l.memo ELSE e.memo END AS TEXT) AS memo,
       e.number AS number, e.sequence AS sequence, e.doc_type AS doc_type, e.origin AS origin,
       e.document AS document,
       CAST(COALESCE(c.display_name, v.display_name, '') AS TEXT) AS payee,
       CAST(COALESCE(rl.reconciliation, '') AS TEXT) AS reconciliation,
       CAST(COALESCE(rl.finished, FALSE) AS BOOLEAN) AS finished,
       CAST(EXISTS (SELECT 1 FROM books_bank_match_lines m WHERE m.line = l.id) AS BOOLEAN) AS bank_matched
FROM books_journal_lines l
JOIN books_accounts a ON a.id = l.account AND a.type IN ('bank', 'credit_card')
JOIN books_journal_entries e ON e.id = l.entry AND e.status = 'posted' AND e.origin != 'void_reversal'
LEFT JOIN books_customers c ON c.id = l.customer
LEFT JOIN books_vendors v ON v.id = l.vendor
LEFT JOIN books_reconciliation_lines rl ON rl.line = l.id
WHERE l.posted = TRUE`
const RECONCILE_LINES_NEW = `SELECT l.id AS id, l.book AS book, l.id AS line, l.account AS account, l.entry AS entry, l.date AS date,
       l.debit AS debit, l.credit AS credit,
       CAST(CASE WHEN l.memo != '' THEN l.memo ELSE e.memo END AS TEXT) AS memo,
       e.number AS number, e.sequence AS sequence, e.doc_type AS doc_type, e.origin AS origin,
       e.document AS document,
       CAST(COALESCE(c.display_name, v.display_name, '') AS TEXT) AS payee,
       CAST(COALESCE(rl.reconciliation, '') AS TEXT) AS reconciliation,
       CAST(COALESCE(rl.finished, FALSE) AS BOOLEAN) AS finished,
       CAST(EXISTS (SELECT 1 FROM books_bank_match_lines m WHERE m.line = l.id) AS BOOLEAN) AS bank_matched
FROM books_journal_lines l
JOIN books_accounts a ON a.id = l.account AND a.type IN ('bank', 'credit_card')
JOIN books_journal_entries e ON e.id = l.entry AND e.status = 'posted' AND e.origin != 'void_reversal'
LEFT JOIN books_customers c ON c.id = l.customer
LEFT JOIN books_vendors v ON v.id = l.vendor
LEFT JOIN books_reconciliation_lines rl ON rl.line = l.id
WHERE l.posted = TRUE`

// 2100000040 RECONCILED_LINES_VIEW.
const RECONCILED_LINES_OLD = `SELECT rl.id AS id, rl.reconciliation AS reconciliation, rl.account AS account,
       rl.entry AS entry, rl.date AS date, rl.debit AS debit, rl.credit AS credit,
       CAST(l.position AS NUMERIC) AS position,
       CAST(r.currency AS TEXT) AS currency,
       CAST(CASE WHEN l.memo != '' THEN l.memo ELSE e.memo END AS TEXT) AS memo,
       CAST(COALESCE(c.display_name, v.display_name, '') AS TEXT) AS payee
FROM books_reconciliation_lines rl
JOIN books_reconciliations r ON r.id = rl.reconciliation AND r.status = 'finished'
JOIN books_journal_lines l ON l.id = rl.line
JOIN books_journal_entries e ON e.id = rl.entry
LEFT JOIN books_customers c ON c.id = l.customer
LEFT JOIN books_vendors v ON v.id = l.vendor`
const RECONCILED_LINES_NEW = `SELECT rl.id AS id, rl.book AS book, rl.reconciliation AS reconciliation, rl.account AS account,
       rl.entry AS entry, rl.date AS date, rl.debit AS debit, rl.credit AS credit,
       CAST(l.position AS NUMERIC) AS position,
       CAST(r.currency AS TEXT) AS currency,
       CAST(CASE WHEN l.memo != '' THEN l.memo ELSE e.memo END AS TEXT) AS memo,
       CAST(COALESCE(c.display_name, v.display_name, '') AS TEXT) AS payee
FROM books_reconciliation_lines rl
JOIN books_reconciliations r ON r.id = rl.reconciliation AND r.status = 'finished'
JOIN books_journal_lines l ON l.id = rl.line
JOIN books_journal_entries e ON e.id = rl.entry
LEFT JOIN books_customers c ON c.id = l.customer
LEFT JOIN books_vendors v ON v.id = l.vendor`

// 2100000037 UNDEPOSITED.
const UNDEPOSITED_OLD = `SELECT l.id AS id, l.id AS line, l.entry AS entry, l.account AS account, l.date AS date,
       e.doc_type AS doc_type, e.origin AS origin, e.number AS number, e.document AS document,
       l.customer AS customer, l.vendor AS vendor,
       CAST(l.debit - l.credit AS INTEGER) AS amount,
       CAST(COALESCE(p.payment_method, sr.payment_method, vr.payment_method, rr.payment_method, '') AS TEXT) AS payment_method,
       CAST(COALESCE(p.reference_no, sr.reference_no, vr.reference_no, rr.reference_no, '') AS TEXT) AS reference_no,
       l.memo AS memo
FROM books_accounts a
JOIN books_journal_lines l ON l.account = a.id AND l.posted = TRUE
JOIN books_journal_entries e ON e.id = l.entry AND e.status = 'posted' AND e.origin != 'void_reversal'
     AND e.doc_type != 'deposit'
LEFT JOIN books_payments p ON p.id = e.document
LEFT JOIN books_sales_receipts sr ON sr.id = e.document
LEFT JOIN books_vendor_refunds vr ON vr.id = e.document
LEFT JOIN books_refund_receipts rr ON rr.id = e.document
WHERE a.detail_type = 'undeposited_funds'
  AND NOT EXISTS (SELECT 1 FROM books_deposit_items di WHERE di.line = l.id AND di.posted = TRUE)`
const UNDEPOSITED_NEW = `SELECT l.id AS id, l.book AS book, l.id AS line, l.entry AS entry, l.account AS account, l.date AS date,
       e.doc_type AS doc_type, e.origin AS origin, e.number AS number, e.document AS document,
       l.customer AS customer, l.vendor AS vendor,
       CAST(l.debit - l.credit AS INTEGER) AS amount,
       CAST(COALESCE(p.payment_method, sr.payment_method, vr.payment_method, rr.payment_method, '') AS TEXT) AS payment_method,
       CAST(COALESCE(p.reference_no, sr.reference_no, vr.reference_no, rr.reference_no, '') AS TEXT) AS reference_no,
       l.memo AS memo
FROM books_accounts a
JOIN books_journal_lines l ON l.account = a.id AND l.posted = TRUE
JOIN books_journal_entries e ON e.id = l.entry AND e.status = 'posted' AND e.origin != 'void_reversal'
     AND e.doc_type != 'deposit'
LEFT JOIN books_payments p ON p.id = e.document
LEFT JOIN books_sales_receipts sr ON sr.id = e.document
LEFT JOIN books_vendor_refunds vr ON vr.id = e.document
LEFT JOIN books_refund_receipts rr ON rr.id = e.document
WHERE a.detail_type = 'undeposited_funds'
  AND NOT EXISTS (SELECT 1 FROM books_deposit_items di WHERE di.line = l.id AND di.posted = TRUE)`

// 2100000030 SUGGESTIONS.
const SUGGESTIONS_OLD = `SELECT (t.id || l.id) AS id, t.id AS bank_transaction, t.connection AS connection,
       l.id AS line, l.entry AS entry, l.date AS date,
       CAST(ABS(julianday(l.date) - julianday(t.date)) AS INTEGER) AS days_apart
FROM books_bank_transactions t
JOIN books_bank_connections c ON c.id = t.connection
JOIN books_journal_lines l ON l.account = c.account AND l.posted = TRUE
     AND ((t.amount > 0 AND l.debit = t.amount) OR (t.amount < 0 AND l.credit = -t.amount))
     AND l.date >= date(t.date, '-90 days')
     AND l.date <= date(t.date, '+7 days')
JOIN books_journal_entries e ON e.id = l.entry AND e.status = 'posted' AND e.origin != 'void_reversal'
WHERE t.status = 'for_review'
  AND NOT EXISTS (SELECT 1 FROM books_bank_match_lines m WHERE m.line = l.id)`
const SUGGESTIONS_NEW = `SELECT (t.id || l.id) AS id, t.book AS book, t.id AS bank_transaction, t.connection AS connection,
       l.id AS line, l.entry AS entry, l.date AS date,
       CAST(ABS(julianday(l.date) - julianday(t.date)) AS INTEGER) AS days_apart
FROM books_bank_transactions t
JOIN books_bank_connections c ON c.id = t.connection
JOIN books_journal_lines l ON l.account = c.account AND l.posted = TRUE
     AND ((t.amount > 0 AND l.debit = t.amount) OR (t.amount < 0 AND l.credit = -t.amount))
     AND l.date >= date(t.date, '-90 days')
     AND l.date <= date(t.date, '+7 days')
JOIN books_journal_entries e ON e.id = l.entry AND e.status = 'posted' AND e.origin != 'void_reversal'
WHERE t.status = 'for_review'
  AND NOT EXISTS (SELECT 1 FROM books_bank_match_lines m WHERE m.line = l.id)`

// 2100000025: the sale lines view selects LINE_COLUMNS, with book added.
const REFUND_LINE_COLUMNS = [
    'refund_receipt',
    'kind',
    'product',
    'description',
    'quantity',
    'rate',
    'percent_ppm',
    'amount',
    'taxable',
    'position',
    'created',
    'updated',
]
const refundSaleLines = columns =>
    [
        `SELECT l.id, ${columns.map(column => `l.${column}`).join(', ')}`,
        'FROM books_refund_receipt_lines l',
        'JOIN books_refund_receipts r ON r.id = l.refund_receipt',
        "WHERE r.credit_memo = ''",
    ].join(' ')
const REFUND_SALE_LINES_OLD = refundSaleLines(REFUND_LINE_COLUMNS)
const REFUND_SALE_LINES_NEW = refundSaleLines([...REFUND_LINE_COLUMNS, 'book'])

// 2100000014 PUBLIC_QUERY.
const ESTIMATE_PUBLIC_OLD = `SELECT
    e.id,
    e.public_token AS token,
    e.number,
    e.status,
    e.date,
    e.expiration_date,
    e.accepted_by,
    e.accepted_date,
    e.total,
    CAST(COALESCE(NULLIF(e.currency, ''), s.currency) AS TEXT) AS currency,
    e.message,
    c.display_name AS customer_name,
    s.business_name,
    s.email AS business_email,
    s.phone AS business_phone
FROM books_estimates e
JOIN books_customers c ON c.id = e.customer
LEFT JOIN books_settings s ON s.id = 'bookssettings01'`
const ESTIMATE_PUBLIC_NEW = `SELECT
    e.id,
    e.public_token AS token,
    e.number,
    e.status,
    e.date,
    e.expiration_date,
    e.accepted_by,
    e.accepted_date,
    e.total,
    CAST(COALESCE(NULLIF(e.currency, ''), s.currency) AS TEXT) AS currency,
    e.message,
    c.display_name AS customer_name,
    s.business_name,
    s.email AS business_email,
    s.phone AS business_phone
FROM books_estimates e
JOIN books_customers c ON c.id = e.customer
LEFT JOIN books_settings s ON s.book = e.book`

// 2100000034 PUBLIC_QUERY.
const INVOICE_PUBLIC_OLD = `SELECT
    i.id,
    i.public_token AS token,
    i.number,
    i.status,
    i.date,
    i.due_date,
    i.total,
    i.balance,
    i.written_off AS written_off,
    CAST((
        SELECT TOTAL(a.amount) FROM books_credit_memo_applications a WHERE a.invoice = i.id
    ) AS INTEGER) AS credited,
    CAST(COALESCE(NULLIF(i.currency, ''), s.currency) AS TEXT) AS currency,
    i.message,
    c.display_name AS customer_name,
    r.public_token AS replaced_by_token,
    r.number AS replaced_by_number,
    s.business_name,
    s.email AS business_email,
    s.phone AS business_phone
FROM books_invoices i
JOIN books_customers c ON c.id = i.customer
LEFT JOIN books_invoices r ON r.id = i.replaced_by
LEFT JOIN books_settings s ON s.id = 'bookssettings01'
WHERE i.status IN ('posted', 'void')`
const INVOICE_PUBLIC_NEW = `SELECT
    i.id,
    i.public_token AS token,
    i.number,
    i.status,
    i.date,
    i.due_date,
    i.total,
    i.balance,
    i.written_off AS written_off,
    CAST((
        SELECT TOTAL(a.amount) FROM books_credit_memo_applications a WHERE a.invoice = i.id
    ) AS INTEGER) AS credited,
    CAST(COALESCE(NULLIF(i.currency, ''), s.currency) AS TEXT) AS currency,
    i.message,
    c.display_name AS customer_name,
    r.public_token AS replaced_by_token,
    r.number AS replaced_by_number,
    s.business_name,
    s.email AS business_email,
    s.phone AS business_phone
FROM books_invoices i
JOIN books_customers c ON c.id = i.customer
LEFT JOIN books_invoices r ON r.id = i.replaced_by
LEFT JOIN books_settings s ON s.book = i.book
WHERE i.status IN ('posted', 'void')`

const VIEWS = [
    ['books_party_balances', PARTY_BALANCES_OLD, PARTY_BALANCES_NEW],
    ['books_invoice_due_totals', INVOICE_DUE_TOTALS_OLD, INVOICE_DUE_TOTALS_NEW],
    ['books_payment_day_totals', PAYMENT_DAY_TOTALS_OLD, PAYMENT_DAY_TOTALS_NEW],
    ['books_reconcile_lines', RECONCILE_LINES_OLD, RECONCILE_LINES_NEW],
    ['books_reconciled_lines', RECONCILED_LINES_OLD, RECONCILED_LINES_NEW],
    ['books_undeposited_items', UNDEPOSITED_OLD, UNDEPOSITED_NEW],
    ['books_bank_match_suggestions', SUGGESTIONS_OLD, SUGGESTIONS_NEW],
    ['books_refund_receipt_sale_lines', REFUND_SALE_LINES_OLD, REFUND_SALE_LINES_NEW],
    ['books_estimate_public', ESTIMATE_PUBLIC_OLD, ESTIMATE_PUBLIC_NEW],
    ['books_invoice_public', INVOICE_PUBLIC_OLD, INVOICE_PUBLIC_NEW],
]

// The audit log rows come from core's audit_logs, which has no book. A row
// takes the book of the live row it names, else the book in its delete
// snapshot, else the oldest book: a row written before books were split, of a
// record deleted since, belongs to the one book there was.
//
// One literal subquery per scoped table (the same names as 2100000054's TABLES).
const LIVE_BOOK = [
    "WHEN 'books_account_balances' THEN (SELECT x.book FROM books_account_balances x WHERE x.id = a.resource_id)",
    "WHEN 'books_accounts' THEN (SELECT x.book FROM books_accounts x WHERE x.id = a.resource_id)",
    "WHEN 'books_attachments' THEN (SELECT x.book FROM books_attachments x WHERE x.id = a.resource_id)",
    "WHEN 'books_bank_categorizations' THEN (SELECT x.book FROM books_bank_categorizations x WHERE x.id = a.resource_id)",
    "WHEN 'books_bank_connections' THEN (SELECT x.book FROM books_bank_connections x WHERE x.id = a.resource_id)",
    "WHEN 'books_bank_file_contents' THEN (SELECT x.book FROM books_bank_file_contents x WHERE x.id = a.resource_id)",
    "WHEN 'books_bank_files' THEN (SELECT x.book FROM books_bank_files x WHERE x.id = a.resource_id)",
    "WHEN 'books_bank_imports' THEN (SELECT x.book FROM books_bank_imports x WHERE x.id = a.resource_id)",
    "WHEN 'books_bank_match_lines' THEN (SELECT x.book FROM books_bank_match_lines x WHERE x.id = a.resource_id)",
    "WHEN 'books_bank_matches' THEN (SELECT x.book FROM books_bank_matches x WHERE x.id = a.resource_id)",
    "WHEN 'books_bank_transactions' THEN (SELECT x.book FROM books_bank_transactions x WHERE x.id = a.resource_id)",
    "WHEN 'books_bill_lines' THEN (SELECT x.book FROM books_bill_lines x WHERE x.id = a.resource_id)",
    "WHEN 'books_bill_payment_lines' THEN (SELECT x.book FROM books_bill_payment_lines x WHERE x.id = a.resource_id)",
    "WHEN 'books_bill_payments' THEN (SELECT x.book FROM books_bill_payments x WHERE x.id = a.resource_id)",
    "WHEN 'books_bills' THEN (SELECT x.book FROM books_bills x WHERE x.id = a.resource_id)",
    "WHEN 'books_bin_stock' THEN (SELECT x.book FROM books_bin_stock x WHERE x.id = a.resource_id)",
    "WHEN 'books_bin_transfers' THEN (SELECT x.book FROM books_bin_transfers x WHERE x.id = a.resource_id)",
    "WHEN 'books_bins' THEN (SELECT x.book FROM books_bins x WHERE x.id = a.resource_id)",
    "WHEN 'books_bundle_items' THEN (SELECT x.book FROM books_bundle_items x WHERE x.id = a.resource_id)",
    "WHEN 'books_cash_basis_balances' THEN (SELECT x.book FROM books_cash_basis_balances x WHERE x.id = a.resource_id)",
    "WHEN 'books_cash_basis_lines' THEN (SELECT x.book FROM books_cash_basis_lines x WHERE x.id = a.resource_id)",
    "WHEN 'books_cash_basis_tax_lines' THEN (SELECT x.book FROM books_cash_basis_tax_lines x WHERE x.id = a.resource_id)",
    "WHEN 'books_close_overrides' THEN (SELECT x.book FROM books_close_overrides x WHERE x.id = a.resource_id)",
    "WHEN 'books_credit_memo_applications' THEN (SELECT x.book FROM books_credit_memo_applications x WHERE x.id = a.resource_id)",
    "WHEN 'books_credit_memo_lines' THEN (SELECT x.book FROM books_credit_memo_lines x WHERE x.id = a.resource_id)",
    "WHEN 'books_credit_memo_tax_lines' THEN (SELECT x.book FROM books_credit_memo_tax_lines x WHERE x.id = a.resource_id)",
    "WHEN 'books_credit_memos' THEN (SELECT x.book FROM books_credit_memos x WHERE x.id = a.resource_id)",
    "WHEN 'books_customers' THEN (SELECT x.book FROM books_customers x WHERE x.id = a.resource_id)",
    "WHEN 'books_deposit_items' THEN (SELECT x.book FROM books_deposit_items x WHERE x.id = a.resource_id)",
    "WHEN 'books_deposit_lines' THEN (SELECT x.book FROM books_deposit_lines x WHERE x.id = a.resource_id)",
    "WHEN 'books_deposits' THEN (SELECT x.book FROM books_deposits x WHERE x.id = a.resource_id)",
    "WHEN 'books_doc_sequences' THEN (SELECT x.book FROM books_doc_sequences x WHERE x.id = a.resource_id)",
    "WHEN 'books_document_sends' THEN (SELECT x.book FROM books_document_sends x WHERE x.id = a.resource_id)",
    "WHEN 'books_estimate_lines' THEN (SELECT x.book FROM books_estimate_lines x WHERE x.id = a.resource_id)",
    "WHEN 'books_estimate_responses' THEN (SELECT x.book FROM books_estimate_responses x WHERE x.id = a.resource_id)",
    "WHEN 'books_estimates' THEN (SELECT x.book FROM books_estimates x WHERE x.id = a.resource_id)",
    "WHEN 'books_expense_lines' THEN (SELECT x.book FROM books_expense_lines x WHERE x.id = a.resource_id)",
    "WHEN 'books_expenses' THEN (SELECT x.book FROM books_expenses x WHERE x.id = a.resource_id)",
    "WHEN 'books_inventory_adjustment_lines' THEN (SELECT x.book FROM books_inventory_adjustment_lines x WHERE x.id = a.resource_id)",
    "WHEN 'books_inventory_adjustments' THEN (SELECT x.book FROM books_inventory_adjustments x WHERE x.id = a.resource_id)",
    "WHEN 'books_invoice_lines' THEN (SELECT x.book FROM books_invoice_lines x WHERE x.id = a.resource_id)",
    "WHEN 'books_invoice_tax_lines' THEN (SELECT x.book FROM books_invoice_tax_lines x WHERE x.id = a.resource_id)",
    "WHEN 'books_invoices' THEN (SELECT x.book FROM books_invoices x WHERE x.id = a.resource_id)",
    "WHEN 'books_journal_entries' THEN (SELECT x.book FROM books_journal_entries x WHERE x.id = a.resource_id)",
    "WHEN 'books_journal_lines' THEN (SELECT x.book FROM books_journal_lines x WHERE x.id = a.resource_id)",
    "WHEN 'books_party_contacts' THEN (SELECT x.book FROM books_party_contacts x WHERE x.id = a.resource_id)",
    "WHEN 'books_payable_items' THEN (SELECT x.book FROM books_payable_items x WHERE x.id = a.resource_id)",
    "WHEN 'books_payment_applications' THEN (SELECT x.book FROM books_payment_applications x WHERE x.id = a.resource_id)",
    "WHEN 'books_payments' THEN (SELECT x.book FROM books_payments x WHERE x.id = a.resource_id)",
    "WHEN 'books_products' THEN (SELECT x.book FROM books_products x WHERE x.id = a.resource_id)",
    "WHEN 'books_purchase_order_lines' THEN (SELECT x.book FROM books_purchase_order_lines x WHERE x.id = a.resource_id)",
    "WHEN 'books_purchase_orders' THEN (SELECT x.book FROM books_purchase_orders x WHERE x.id = a.resource_id)",
    "WHEN 'books_receivable_items' THEN (SELECT x.book FROM books_receivable_items x WHERE x.id = a.resource_id)",
    "WHEN 'books_reconciliation_lines' THEN (SELECT x.book FROM books_reconciliation_lines x WHERE x.id = a.resource_id)",
    "WHEN 'books_reconciliations' THEN (SELECT x.book FROM books_reconciliations x WHERE x.id = a.resource_id)",
    "WHEN 'books_refund_receipt_credits' THEN (SELECT x.book FROM books_refund_receipt_credits x WHERE x.id = a.resource_id)",
    "WHEN 'books_refund_receipt_lines' THEN (SELECT x.book FROM books_refund_receipt_lines x WHERE x.id = a.resource_id)",
    "WHEN 'books_refund_receipt_tax_lines' THEN (SELECT x.book FROM books_refund_receipt_tax_lines x WHERE x.id = a.resource_id)",
    "WHEN 'books_refund_receipts' THEN (SELECT x.book FROM books_refund_receipts x WHERE x.id = a.resource_id)",
    "WHEN 'books_sales_receipt_lines' THEN (SELECT x.book FROM books_sales_receipt_lines x WHERE x.id = a.resource_id)",
    "WHEN 'books_sales_receipt_tax_lines' THEN (SELECT x.book FROM books_sales_receipt_tax_lines x WHERE x.id = a.resource_id)",
    "WHEN 'books_sales_receipts' THEN (SELECT x.book FROM books_sales_receipts x WHERE x.id = a.resource_id)",
    "WHEN 'books_settings' THEN (SELECT x.book FROM books_settings x WHERE x.id = a.resource_id)",
    "WHEN 'books_sidebar_shortcuts' THEN (SELECT x.book FROM books_sidebar_shortcuts x WHERE x.id = a.resource_id)",
    "WHEN 'books_statements' THEN (SELECT x.book FROM books_statements x WHERE x.id = a.resource_id)",
    "WHEN 'books_stock_layers' THEN (SELECT x.book FROM books_stock_layers x WHERE x.id = a.resource_id)",
    "WHEN 'books_stock_moves' THEN (SELECT x.book FROM books_stock_moves x WHERE x.id = a.resource_id)",
    "WHEN 'books_tax_agencies' THEN (SELECT x.book FROM books_tax_agencies x WHERE x.id = a.resource_id)",
    "WHEN 'books_tax_rates' THEN (SELECT x.book FROM books_tax_rates x WHERE x.id = a.resource_id)",
    "WHEN 'books_vendor_credit_applications' THEN (SELECT x.book FROM books_vendor_credit_applications x WHERE x.id = a.resource_id)",
    "WHEN 'books_vendor_credit_lines' THEN (SELECT x.book FROM books_vendor_credit_lines x WHERE x.id = a.resource_id)",
    "WHEN 'books_vendor_credits' THEN (SELECT x.book FROM books_vendor_credits x WHERE x.id = a.resource_id)",
    "WHEN 'books_vendor_refund_lines' THEN (SELECT x.book FROM books_vendor_refund_lines x WHERE x.id = a.resource_id)",
    "WHEN 'books_vendor_refunds' THEN (SELECT x.book FROM books_vendor_refunds x WHERE x.id = a.resource_id)",
    "WHEN 'books_vendors' THEN (SELECT x.book FROM books_vendors x WHERE x.id = a.resource_id)",
    "WHEN 'books_write_offs' THEN (SELECT x.book FROM books_write_offs x WHERE x.id = a.resource_id)",
].join(' ')
const AUDIT_BOOK = `CAST(COALESCE(
    NULLIF(CASE a.resource_type ${LIVE_BOOK} END, ''),
    NULLIF(json_extract(a.snapshot, '$.book'), ''),
    (SELECT b.id FROM books_books b ORDER BY b.created, b.id LIMIT 1)) AS TEXT) AS book`
const AUDIT_ID = 'a.id AS id,'
const AUDIT_ID_WITH_BOOK = `a.id AS id, ${AUDIT_BOOK},`

const setQuery = (app, name, query) => {
    const view = app.findCollectionByNameOrId(name)
    view.viewQuery = query
    app.save(view)
}

migrate(
    app => {
        for (const [name, , query] of VIEWS) setQuery(app, name, query)
        // The audit query is read from the view, not repeated: 2100000048 built
        // it from line lists this migration would otherwise have to copy.
        const audit = app.findCollectionByNameOrId('books_audit_log')
        if (!audit.viewQuery.includes(AUDIT_ID)) {
            throw new Error('2100000055: the books_audit_log query has no "a.id AS id," column')
        }
        setQuery(app, 'books_audit_log', audit.viewQuery.replace(AUDIT_ID, AUDIT_ID_WITH_BOOK))
    },
    app => {
        for (const [name, query] of VIEWS) setQuery(app, name, query)
        const audit = app.findCollectionByNameOrId('books_audit_log')
        setQuery(app, 'books_audit_log', audit.viewQuery.replace(AUDIT_ID_WITH_BOOK, AUDIT_ID))
    }
)
