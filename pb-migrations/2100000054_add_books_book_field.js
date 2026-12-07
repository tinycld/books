/// <reference path="../../tinycld/server/pb_data/types.d.ts" />
// Every Books row belongs to one book.
//
// Adds book (the id of a books_books row) to each Books base collection, files
// every existing row under the one book 2100000053 created, indexes book, and
// adds book to the key of every business-key unique index (a code, a name, a
// number, a doc_type, a period, a user's shortcuts), so two books can both
// have invoice 1001 or account 1000. books_settings becomes one row per book.
//
// A unique index whose key columns are all record ids of Books rows, or a
// public token, keeps its key: those values are unique in the whole install,
// so book adds nothing, and a lookup by the id alone keeps its index.
// GLOBAL_KEYS names those indexes; every other unique index gets book.
//
// book is not required in the schema: the client cannot pick a book yet, and a
// required field would make every generated insert type demand it. The Go
// hook (server/book_scope.go) fills and checks book on every save instead.
//
// book is a text field, not a relation: PocketBase reads the target row of a
// relation on every save to check it exists, one statement for each row, and
// a document of a thousand lines would pay a thousand. The hook checks book
// against an in-memory set of the book ids.
// server/book_scope_list.go lists the same tables; a test keeps them in step.
const TABLES = [
    'books_account_balances', 'books_accounts', 'books_attachments',
    'books_bank_categorizations', 'books_bank_connections', 'books_bank_file_contents',
    'books_bank_files', 'books_bank_imports', 'books_bank_match_lines', 'books_bank_matches',
    'books_bank_transactions', 'books_bill_lines', 'books_bill_payment_lines',
    'books_bill_payments', 'books_bills', 'books_bin_stock', 'books_bin_transfers',
    'books_bins', 'books_bundle_items', 'books_cash_basis_balances', 'books_cash_basis_lines',
    'books_cash_basis_tax_lines', 'books_close_overrides', 'books_credit_memo_applications',
    'books_credit_memo_lines', 'books_credit_memo_tax_lines', 'books_credit_memos',
    'books_customers', 'books_deposit_items', 'books_deposit_lines', 'books_deposits',
    'books_doc_sequences', 'books_document_sends', 'books_estimate_lines',
    'books_estimate_responses', 'books_estimates', 'books_expense_lines', 'books_expenses',
    'books_inventory_adjustment_lines', 'books_inventory_adjustments', 'books_invoice_lines',
    'books_invoice_tax_lines', 'books_invoices', 'books_journal_entries', 'books_journal_lines',
    'books_party_contacts', 'books_payable_items', 'books_payment_applications',
    'books_payments', 'books_products', 'books_purchase_order_lines', 'books_purchase_orders',
    'books_receivable_items', 'books_reconciliation_lines', 'books_reconciliations',
    'books_refund_receipt_credits', 'books_refund_receipt_lines', 'books_refund_receipt_tax_lines',
    'books_refund_receipts', 'books_sales_receipt_lines', 'books_sales_receipt_tax_lines',
    'books_sales_receipts', 'books_settings', 'books_sidebar_shortcuts', 'books_statements',
    'books_stock_layers', 'books_stock_moves', 'books_tax_agencies', 'books_tax_rates',
    'books_vendor_credit_applications', 'books_vendor_credit_lines', 'books_vendor_credits',
    'books_vendor_refund_lines', 'books_vendor_refunds', 'books_vendors', 'books_write_offs',
]

// One literal statement per table in TABLES, same order.
const BACKFILL = [
    'UPDATE books_account_balances SET book = {:book}',
    'UPDATE books_accounts SET book = {:book}',
    'UPDATE books_attachments SET book = {:book}',
    'UPDATE books_bank_categorizations SET book = {:book}',
    'UPDATE books_bank_connections SET book = {:book}',
    'UPDATE books_bank_file_contents SET book = {:book}',
    'UPDATE books_bank_files SET book = {:book}',
    'UPDATE books_bank_imports SET book = {:book}',
    'UPDATE books_bank_match_lines SET book = {:book}',
    'UPDATE books_bank_matches SET book = {:book}',
    'UPDATE books_bank_transactions SET book = {:book}',
    'UPDATE books_bill_lines SET book = {:book}',
    'UPDATE books_bill_payment_lines SET book = {:book}',
    'UPDATE books_bill_payments SET book = {:book}',
    'UPDATE books_bills SET book = {:book}',
    'UPDATE books_bin_stock SET book = {:book}',
    'UPDATE books_bin_transfers SET book = {:book}',
    'UPDATE books_bins SET book = {:book}',
    'UPDATE books_bundle_items SET book = {:book}',
    'UPDATE books_cash_basis_balances SET book = {:book}',
    'UPDATE books_cash_basis_lines SET book = {:book}',
    'UPDATE books_cash_basis_tax_lines SET book = {:book}',
    'UPDATE books_close_overrides SET book = {:book}',
    'UPDATE books_credit_memo_applications SET book = {:book}',
    'UPDATE books_credit_memo_lines SET book = {:book}',
    'UPDATE books_credit_memo_tax_lines SET book = {:book}',
    'UPDATE books_credit_memos SET book = {:book}',
    'UPDATE books_customers SET book = {:book}',
    'UPDATE books_deposit_items SET book = {:book}',
    'UPDATE books_deposit_lines SET book = {:book}',
    'UPDATE books_deposits SET book = {:book}',
    'UPDATE books_doc_sequences SET book = {:book}',
    'UPDATE books_document_sends SET book = {:book}',
    'UPDATE books_estimate_lines SET book = {:book}',
    'UPDATE books_estimate_responses SET book = {:book}',
    'UPDATE books_estimates SET book = {:book}',
    'UPDATE books_expense_lines SET book = {:book}',
    'UPDATE books_expenses SET book = {:book}',
    'UPDATE books_inventory_adjustment_lines SET book = {:book}',
    'UPDATE books_inventory_adjustments SET book = {:book}',
    'UPDATE books_invoice_lines SET book = {:book}',
    'UPDATE books_invoice_tax_lines SET book = {:book}',
    'UPDATE books_invoices SET book = {:book}',
    'UPDATE books_journal_entries SET book = {:book}',
    'UPDATE books_journal_lines SET book = {:book}',
    'UPDATE books_party_contacts SET book = {:book}',
    'UPDATE books_payable_items SET book = {:book}',
    'UPDATE books_payment_applications SET book = {:book}',
    'UPDATE books_payments SET book = {:book}',
    'UPDATE books_products SET book = {:book}',
    'UPDATE books_purchase_order_lines SET book = {:book}',
    'UPDATE books_purchase_orders SET book = {:book}',
    'UPDATE books_receivable_items SET book = {:book}',
    'UPDATE books_reconciliation_lines SET book = {:book}',
    'UPDATE books_reconciliations SET book = {:book}',
    'UPDATE books_refund_receipt_credits SET book = {:book}',
    'UPDATE books_refund_receipt_lines SET book = {:book}',
    'UPDATE books_refund_receipt_tax_lines SET book = {:book}',
    'UPDATE books_refund_receipts SET book = {:book}',
    'UPDATE books_sales_receipt_lines SET book = {:book}',
    'UPDATE books_sales_receipt_tax_lines SET book = {:book}',
    'UPDATE books_sales_receipts SET book = {:book}',
    'UPDATE books_settings SET book = {:book}',
    'UPDATE books_sidebar_shortcuts SET book = {:book}',
    'UPDATE books_statements SET book = {:book}',
    'UPDATE books_stock_layers SET book = {:book}',
    'UPDATE books_stock_moves SET book = {:book}',
    'UPDATE books_tax_agencies SET book = {:book}',
    'UPDATE books_tax_rates SET book = {:book}',
    'UPDATE books_vendor_credit_applications SET book = {:book}',
    'UPDATE books_vendor_credit_lines SET book = {:book}',
    'UPDATE books_vendor_credits SET book = {:book}',
    'UPDATE books_vendor_refund_lines SET book = {:book}',
    'UPDATE books_vendor_refunds SET book = {:book}',
    'UPDATE books_vendors SET book = {:book}',
    'UPDATE books_write_offs SET book = {:book}',
]

// Unique indexes keyed only by record ids of Books rows or by a public token.
// server/book_schema_test.go checks each key column is an id or a token.
const GLOBAL_KEYS = [
    'idx_books_bank_categorizations_entry',
    'idx_books_bank_categorizations_txn',
    'idx_books_bank_connections_account',
    'idx_books_bank_file_contents_file',
    'idx_books_bank_match_lines_line',
    'idx_books_bank_matches_txn',
    'idx_books_bill_payment_lines_payment_bill',
    'idx_books_bin_stock_product_bin',
    'idx_books_deposit_items_deposit_line',
    'idx_books_deposit_items_posted_line',
    'idx_books_estimates_public_token',
    'idx_books_invoices_public_token',
    'idx_books_je_one_reversal',
    'idx_books_payment_applications_payment_invoice',
    'idx_books_reconciliation_lines_line',
    'idx_books_reconciliations_open',
    'idx_books_refund_receipt_credits_refund',
    'idx_books_vendor_refund_lines_refund_credit',
]

const indexName = index => index.match(/\bINDEX\s+(?:IF\s+NOT\s+EXISTS\s+)?[`"]?(\w+)/i)[1]

const isBusinessKey = index =>
    /^\s*CREATE\s+UNIQUE\s+INDEX/i.test(index) && !GLOBAL_KEYS.includes(indexName(index))

// "CREATE UNIQUE INDEX idx ON t (a, lower(b)) WHERE …" -> "… ON t (a, lower(b), book) WHERE …".
// book goes last, not first: a lookup by the old columns alone (an account
// number, a code) still seeks the index, since SQLite seeks an index only by
// its leading columns. The table name may be quoted: PocketBase's addIndex
// writes ON `t` (`a`).
const widen = index => {
    const on = index.search(/\bON\s+[`"[]?\w+[`"\]]?\s*\(/i)
    let depth = 0
    for (let i = index.indexOf('(', on); on >= 0 && i < index.length; i++) {
        if (index[i] === '(') {
            depth++
        } else if (index[i] === ')') {
            depth--
            if (depth === 0) {
                return `${index.slice(0, i)}, book${index.slice(i)}`
            }
        }
    }
    throw new Error(`2100000054: cannot find the column list of ${index}`)
}

migrate(
    app => {
        if (BACKFILL.length !== TABLES.length) {
            throw new Error('2100000054: BACKFILL must have one statement per table')
        }
        // 2100000053 created exactly one book.
        const book = app.findAllRecords('books_books')[0]
        const globalSeen = []
        for (const name of TABLES) {
            const col = app.findCollectionByNameOrId(name)
            for (const index of col.indexes) {
                if (GLOBAL_KEYS.includes(indexName(index))) {
                    globalSeen.push(indexName(index))
                }
            }
            col.fields.add(new TextField({ name: 'book', max: 15, pattern: '^[a-z0-9]{15}$' }))
            col.indexes = col.indexes.map(index => (isBusinessKey(index) ? widen(index) : index))
            col.indexes.push(`CREATE INDEX idx_${name}_book ON ${name} (book)`)
            app.save(col)
        }
        // A misspelt name would leave nothing out and pass unseen.
        const missing = GLOBAL_KEYS.filter(name => !globalSeen.includes(name))
        if (missing.length > 0) {
            throw new Error(`2100000054: GLOBAL_KEYS names no index: ${missing.join(', ')}`)
        }
        for (const statement of BACKFILL) {
            app.db().newQuery(statement).bind({ book: book.id }).execute()
        }
        // One settings row per book: the plain book index becomes unique.
        const settings = app.findCollectionByNameOrId('books_settings')
        settings.indexes = settings.indexes.filter(index => !index.includes('idx_books_settings_book '))
        settings.indexes.push('CREATE UNIQUE INDEX idx_books_settings_book ON books_settings (book)')
        app.save(settings)
    },
    app => {
        for (const name of TABLES) {
            const col = app.findCollectionByNameOrId(name)
            col.indexes = col.indexes
                .filter(index => !index.includes(`idx_${name}_book `))
                .map(index => index.replace(/, book\)/, ')'))
            col.fields.removeByName('book')
            app.save(col)
        }
    }
)
