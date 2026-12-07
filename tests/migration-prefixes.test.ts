import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// Carried check 2 (vendor credit spec, checkpoint 1): PocketBase runs migrations in file
// name order, and two files with one numeric prefix run in an order no one chose. The
// audit log view reads audit_logs, users (both core) and the line collections of its
// LINES list, so it runs after each migration that creates one of those line
// collections. A later migration that creates a collection the view does not read may
// run after it; each such migration is named in AFTER_AUDIT (the bank matches at 30 came
// before the credit memo applications at 31, whose lines the view reads, so the view moved
// to 32, then to 34). Vendor Balance (D17, amendment 2): the books_journal_lines
// (account, posted, vendor, date) index takes 2100000032, the number the audit view left
// free when it moved to 34, because it adds an index and creates no collection the view
// reads. Bank-categorize spec §4 Schema: the bank categorizations take 2100000035, after
// the audit view, which reads none of their collections; Books 0.1.0 is unreleased, and
// the view does not move. The vendor party balances rewrite creates no collection, so it
// may run before the audit view. A/R Aging (D8): the receivable items migration takes
// 2100000028, the number the write-off spec left free, after the payments and credit
// memos it reads. books_receivable_items is stored, not audited: only Books' posting
// writes it, and the audit log does not read it. A/P Aging (D1): the payable items
// migration takes 2100000029, the number left free between the receivable items and the
// bank matches, after the bills, bill payments, vendor credits and vendor refunds it
// reads; books_payable_items is stored, not audited, and the audit view does not read it.
// Expenses by Vendor (D11): the covering line indexes take 2100000036, after the audit
// view then at 2100000034, because they add indexes only and create no collection the
// view reads; the bank deposits then moved the view above them. Email and share (plan
// decisions 1 and 2): the document sends take 2100000034, the number the view left free,
// and the audit view reads them as a line collection, so they run before it.
// Reconcile spec §4 Schema: the reconciliations take the next free number at build time,
// after the audit view, which reads none of their collections (books_reconciliations is
// audited through the audit_logs rows the core audit writes, not through the view's LINES).
// The number is not named here: the file is found by its suffix, so a rename to the next
// free number before the unit merges changes no test. Inventory (ADR 3): the inventory
// migration takes 2100000038, the number the view leaves, and the view moves to
// 2100000043, the highest, because it reads the inventory adjustment lines. The
// reconciliations, their report, the dashboard views and the sidebar shortcuts now run
// before the view, which reads none of what they create.

const MIGRATIONS_DIR = join(__dirname, '..', 'pb-migrations')

const MIGRATIONS = readdirSync(MIGRATIONS_DIR)
    .filter(file => file.endsWith('.js'))
    .sort()

// Bank deposit spec §4.1: the deposits take the next free number, 2100000037, because the
// Expenses by Vendor indexes landed first at 2100000036. The view reads the deposits'
// items and lines, so the audit view moves to the highest number, after the bank
// categorizations and the covering indexes too. Inventory (ADR 3): the view moves again,
// to 2100000043, after the inventory migration at 2100000038.
const AUDIT = '2100000043_create_books_audit_log.js'

const INVENTORY = '2100000038_create_books_inventory.js'

const PURCHASE_ORDERS = '2100000048_create_books_purchase_orders.js'

const BINS = '2100000049_create_books_bins.js'

const RECONCILE_SUFFIX = '_create_books_reconciliations.js'

const RECONCILE = MIGRATIONS.filter(file => file.endsWith(RECONCILE_SUFFIX))

// Reconciliation report spec §4 Schema: the finisher's name, the undo rule and the
// reconciled lines view take the next free number after the reconciliations. The view
// reads books_reconciliation_lines, books_reconciliations, the journal lines and entries
// and the parties; the audit view reads none of what it creates.
const REPORT_SUFFIX = '_books_reconciliation_report.js'

const REPORT = MIGRATIONS.filter(file => file.endsWith(REPORT_SUFFIX))

// Dashboard spec §4 "New views": the two dashboard views take the next free number after
// the reconciliation report. They read books_invoices and books_payments; the audit view
// reads neither dashboard view, so they may run after it.
const DASHBOARD_SUFFIX = '_create_books_dashboard_views.js'

const DASHBOARD = MIGRATIONS.filter(file => file.endsWith(DASHBOARD_SUFFIX))

// Sidebar shortcuts: one user's own screen arrangement takes the next free number after the
// dashboard views. It is not audited and the audit view reads nothing of it.
const SHORTCUTS_SUFFIX = '_create_books_sidebar_shortcuts.js'

const SHORTCUTS = MIGRATIONS.filter(file => file.endsWith(SHORTCUTS_SUFFIX))

// URL keys (lib/record-key.ts): the sequence indexes and the reconcile lines view's sequence
// run after the audit view. They add indexes and change a view, and create no collection
// the view reads.
const AFTER_AUDIT: string[] = [
    '2100000044_index_books_document_sequence.js',
    '2100000045_books_reconcile_lines_sequence.js',
]

// Record codes add a code field to the customers, vendors and products, and the products'
// SKU becomes their vendor part number; none of them is a line collection the audit view
// reads, so they also run after it.
const AFTER_AUDIT_FIELDS: string[] = [
    '2100000046_add_books_record_codes.js',
    '2100000047_rename_books_products_sku.js',
    // Purchase order spec §3.14, §4: the orders and their lines run after the view, and
    // because Books v0.0.1 shipped 2100000043, this migration rebuilds the view itself so
    // that it reads the order lines and the purchase order sends (see the test below).
    PURCHASE_ORDERS,
    // Inventory-adjust spec §4: the bins, their stock and the moves between bins run
    // after the view; the audit view reads none of them as a line collection.
    BINS,
    // A reversal line names its root line: one field on the journal lines, which the view
    // already reads, and no new collection.
    '2100000050_add_books_journal_line_reverses_line.js',
    // One more value of the stock moves' kind, for the rows of a re-cost that posts on a
    // later day than its document. No new collection.
    '2100000051_add_books_stock_move_recost_kind.js',
    // Open items: the settles field and its index on the journal lines create no
    // collection, so they run after the view.
    '2100000052_add_books_journal_line_settles.js',
    // Multi-company: the books and their members, the book field on every row, the views,
    // the access per book and the covering indexes that carry the book. The audit view
    // reads no collection they create, and 2100000055 changes the view's own query.
    '2100000053_create_books_books.js',
    '2100000054_add_books_book_field.js',
    '2100000055_add_book_to_books_views.js',
    '2100000056_books_access_per_book.js',
    '2100000057_add_book_to_books_covering_indexes.js',
    // A report's ?book= term on every per-book read rule; rules only, no collection.
    '2100000058_books_rules_read_query_book.js',
    // Indexes for the lookups that name a book; indexes only, no collection.
    '2100000059_books_per_book_lookup_indexes.js',
    // A book's own logo: one file field on the settings row, no collection.
    '2100000060_books_settings_logo.js',
    // Book lifecycle: two fields on the books, their rules and the access view's
    // archived cap; no collection.
    '2100000061_books_books_lifecycle.js',
    // The audit view files a book's and a membership's rows under their book, and its
    // rules show them to the book's admins only; it changes the view, no collection.
    '2100000062_books_audit_books_and_members.js',
]

// The migrations between the inventory migration and the audit view, in their order.
const BEFORE_AUDIT: string[] = [...RECONCILE, ...REPORT, ...DASHBOARD, ...SHORTCUTS]

function prefixOf(file: string): string {
    return file.split('_')[0] ?? file
}

function numberOf(file: string | undefined): number {
    return file === undefined ? Number.NaN : Number(prefixOf(file))
}

function sourceOf(file: string): string {
    return readFileSync(join(MIGRATIONS_DIR, file), 'utf8')
}

// The rows of a migration's top-level `const <name> = [ … ]` list, each row's quoted
// strings in order.
function listRows(file: string, name: string): string[][] {
    const list = new RegExp(`const ${name} = \\[([\\s\\S]*?)\\n\\]`).exec(sourceOf(file))?.[1] ?? ''
    return [...list.matchAll(/\[([^[\]]*)\]/g)].map(row =>
        [...(row[1] ?? '').matchAll(/'([^']*)'/g)].map(value => value[1] ?? '')
    )
}

// The line collections the audit view reads: the first name of each row of its LINES list.
function auditLineCollections(): string[] {
    return listRows(AUDIT, 'LINES')
        .map(row => row[0] ?? '')
        .filter(name => name.startsWith('books_'))
}

// The migrations that create the collection: those that give a collection its name.
function creatorsOf(collection: string): string[] {
    return MIGRATIONS.filter(file => sourceOf(file).includes(`name: '${collection}'`))
}

describe('pb-migrations prefixes', () => {
    it('gives every migration a numeric prefix before the first _', () => {
        expect(MIGRATIONS.length).toBeGreaterThan(0)
        expect(MIGRATIONS.filter(file => !/^\d+$/.test(prefixOf(file)))).toEqual([])
    })

    it('never gives two migrations the same numeric prefix', () => {
        const byPrefix = new Map<string, string[]>()
        for (const file of MIGRATIONS) {
            byPrefix.set(prefixOf(file), [...(byPrefix.get(prefixOf(file)) ?? []), file])
        }
        const shared = [...byPrefix.values()]
            .filter(files => files.length > 1)
            .map(files => files.join(' and '))
        expect(shared).toEqual([])
    })

    it('runs only the named migrations after the audit log view, and only the named ones between the inventory migration and it', () => {
        expect(RECONCILE).toHaveLength(1)
        expect(REPORT).toHaveLength(1)
        expect(numberOf(REPORT[0])).toBeGreaterThan(numberOf(RECONCILE[0]))
        expect(DASHBOARD).toHaveLength(1)
        expect(numberOf(DASHBOARD[0])).toBeGreaterThan(numberOf(REPORT[0]))
        expect(SHORTCUTS).toHaveLength(1)
        expect(numberOf(SHORTCUTS[0])).toBeGreaterThan(numberOf(DASHBOARD[0]))
        const afterAudit = MIGRATIONS.filter(file => numberOf(file) > numberOf(AUDIT))
        expect(afterAudit).toEqual([...AFTER_AUDIT, ...AFTER_AUDIT_FIELDS])
        for (const file of AFTER_AUDIT) expect(sourceOf(file)).not.toContain("name: '")
        const afterInventory = MIGRATIONS.filter(
            file => numberOf(file) > numberOf(INVENTORY) && numberOf(file) < numberOf(AUDIT)
        )
        expect(afterInventory).toEqual(BEFORE_AUDIT)
    })

    it('runs the reconciliations before the audit log view, which reads none of their collections', () => {
        expect(RECONCILE).toHaveLength(1)
        const reconcile = RECONCILE[0] ?? ''
        expect(numberOf(reconcile)).toBeLessThan(numberOf(AUDIT))
        const source = sourceOf(reconcile)
        const read = auditLineCollections().filter(collection =>
            source.includes(`name: '${collection}'`)
        )
        expect(read).toEqual([])
    })

    it('runs the receivable items after the payments and the credit memos', () => {
        const receivable = MIGRATIONS.filter(file =>
            file.endsWith('_create_books_receivable_items.js')
        )
        expect(receivable).toHaveLength(1)
        const payments = MIGRATIONS.find(file => file.endsWith('_create_books_payments.js'))
        const creditMemos = MIGRATIONS.find(file => file.endsWith('_create_books_credit_memos.js'))
        expect(numberOf(receivable[0])).toBeGreaterThan(numberOf(payments))
        expect(numberOf(receivable[0])).toBeGreaterThan(numberOf(creditMemos))
    })

    it('runs the payable items after the bills, the bill payments, the vendor credits and the vendor refunds, and before the audit log view', () => {
        const payable = MIGRATIONS.filter(file => file.endsWith('_create_books_payable_items.js'))
        expect(payable).toHaveLength(1)
        const reads = [
            '_create_books_bills.js',
            '_create_books_bill_payments.js',
            '_create_books_vendor_credits.js',
            '_create_books_vendor_refunds.js',
        ].map(suffix => MIGRATIONS.find(file => file.endsWith(suffix)))
        expect(reads.every(file => file !== undefined)).toBe(true)
        for (const file of reads) {
            expect(numberOf(payable[0])).toBeGreaterThan(numberOf(file))
        }
        expect(numberOf(payable[0])).toBeLessThan(numberOf(AUDIT))
    })

    it('runs the audit log view after every migration that creates a collection the view reads', () => {
        const lines = auditLineCollections()
        expect(lines).toContain('books_journal_lines')
        expect(lines).toContain('books_refund_receipt_lines')
        const lateOrMissing = lines.flatMap(collection => {
            const creators = creatorsOf(collection)
            if (creators.length === 0) return [`${collection}: no migration creates it`]
            return creators
                .filter(file => numberOf(file) >= numberOf(AUDIT))
                .map(file => `${collection}: ${file}`)
        })
        expect(lateOrMissing).toEqual([])
    })

    // Vendor credit spec §4: the vendor credits take 2100000023. Vendor refund spec §4:
    // the vendor refunds take 2100000024. Refund receipt spec §4.1: the refund receipts
    // take 2100000025. Vendor pages spec §4: the party balances view gains its vendor rows
    // in 2100000026. Write-off spec §4.1: the write-offs take 2100000027, 2100000028 stays
    // free for p5-ar-aging, and the audit view moves to 2100000029. A/R Aging spec: the
    // receivable items take 2100000028. Bank-match spec §4 Schema: the bank matches take
    // 2100000030; the view reads none of their collections. Apply credit spec §4.1: the
    // credit memo applications take 2100000031, and because the view reads their lines,
    // the audit view moved to 2100000032. A/P Aging spec §4.1: the payable items take
    // 2100000029. Statements spec §4.2 (Q21): the statements take 2100000033. Bank-deposit
    // spec: the deposits take 2100000037, and because the view reads their item and line
    // rows, the audit view moves to the highest number.
    it('holds the vendor credits at 2100000023, the vendor refunds at 2100000024, the refund receipts at 2100000025, the vendor party balances at 2100000026, the write-offs at 2100000027, the receivable items at 2100000028, the payable items at 2100000029, the bank matches at 2100000030, the credit memo applications at 2100000031 and the statements at 2100000033, before the audit log', () => {
        expect(MIGRATIONS).toContain('2100000023_create_books_vendor_credits.js')
        expect(MIGRATIONS).toContain('2100000024_create_books_vendor_refunds.js')
        expect(MIGRATIONS).toContain('2100000025_create_books_refund_receipts.js')
        expect(MIGRATIONS).toContain('2100000026_add_vendor_party_balances.js')
        expect(MIGRATIONS).toContain('2100000027_create_books_write_offs.js')
        expect(MIGRATIONS.filter(file => prefixOf(file) === '2100000028')).toEqual([
            '2100000028_create_books_receivable_items.js',
        ])
        expect(MIGRATIONS.filter(file => prefixOf(file) === '2100000029')).toEqual([
            '2100000029_create_books_payable_items.js',
        ])
        expect(MIGRATIONS.filter(file => prefixOf(file) === '2100000030')).toEqual([
            '2100000030_create_books_bank_matches.js',
        ])
        expect(MIGRATIONS.filter(file => prefixOf(file) === '2100000031')).toEqual([
            '2100000031_create_books_credit_memo_applications.js',
        ])
        expect(MIGRATIONS.filter(file => prefixOf(file) === '2100000033')).toEqual([
            '2100000033_create_books_statements.js',
        ])
        expect(MIGRATIONS).toContain(AUDIT)
        expect(MIGRATIONS).not.toContain('2100000032_create_books_audit_log.js')
        expect(MIGRATIONS).not.toContain('2100000025_create_books_audit_log.js')
        expect(MIGRATIONS).not.toContain('2100000027_create_books_audit_log.js')
        expect(MIGRATIONS).not.toContain('2100000029_create_books_audit_log.js')
        expect(MIGRATIONS).not.toContain('2100000030_create_books_audit_log.js')
        expect(
            MIGRATIONS.filter(
                file => !AFTER_AUDIT.includes(file) && !AFTER_AUDIT_FIELDS.includes(file)
            ).at(-1)
        ).toBe(AUDIT)
        const matches = sourceOf('2100000030_create_books_bank_matches.js')
        const read = auditLineCollections().filter(collection =>
            matches.includes(`name: '${collection}'`)
        )
        expect(read).toEqual([])
        expect(auditLineCollections()).toContain('books_credit_memo_applications')
    })

    it('holds the covering indexes at 2100000036 and the deposits at 2100000037, before the audit log, which reads their items and lines', () => {
        expect(MIGRATIONS.filter(file => prefixOf(file) === '2100000036')).toEqual([
            '2100000036_index_books_lines_account_date_covering.js',
        ])
        expect(MIGRATIONS.filter(file => prefixOf(file) === '2100000037')).toEqual([
            '2100000037_create_books_deposits.js',
        ])
        expect(MIGRATIONS.filter(file => prefixOf(file) === '2100000043')).toEqual([AUDIT])
        expect(MIGRATIONS).not.toContain('2100000038_create_books_audit_log.js')
        expect(MIGRATIONS).not.toContain('2100000034_create_books_audit_log.js')
        expect(MIGRATIONS).not.toContain('2100000037_create_books_audit_log.js')
        expect(numberOf(AUDIT)).toBeGreaterThan(numberOf('2100000037_create_books_deposits.js'))
        expect(
            MIGRATIONS.filter(
                file => !AFTER_AUDIT.includes(file) && !AFTER_AUDIT_FIELDS.includes(file)
            ).at(-1)
        ).toBe(AUDIT)
        expect(auditLineCollections()).toEqual(
            expect.arrayContaining(['books_deposit_items', 'books_deposit_lines'])
        )
    })

    // Inventory (ADR 3): the inventory migration takes 2100000038 and creates the
    // adjustment lines the view reads, so the view runs after it.
    it('holds the inventory migration at 2100000038, before the audit log, which reads the adjustment lines', () => {
        expect(MIGRATIONS.filter(file => prefixOf(file) === '2100000038')).toEqual([INVENTORY])
        expect(creatorsOf('books_inventory_adjustment_lines')).toEqual([INVENTORY])
        expect(numberOf(INVENTORY)).toBeLessThan(numberOf(AUDIT))
        expect(auditLineCollections()).toContain('books_inventory_adjustment_lines')
    })

    // Email-share plan decision 1: the document sends take 2100000034, the number the
    // audit view left free, and the view reads them (plan decision 2), so
    // the sends run before it.
    it('holds the document sends at 2100000034, before the audit log, which reads them', () => {
        expect(MIGRATIONS.filter(file => prefixOf(file) === '2100000034')).toEqual([
            '2100000034_create_books_document_sends.js',
        ])
        expect(creatorsOf('books_document_sends')).toEqual([
            '2100000034_create_books_document_sends.js',
        ])
        expect(numberOf('2100000034_create_books_document_sends.js')).toBeLessThan(numberOf(AUDIT))
        expect(auditLineCollections()).toContain('books_document_sends')
    })

    // Purchase order spec §3.14: the audit view reads the order lines (their parent is
    // the order) and the purchase order sends, as it reads the estimate's. Books v0.0.1
    // shipped 2100000043, so 2100000048 rebuilds the view with those rows added to its
    // LINES and SEND_PARENTS rows, after it creates the order lines; 2100000043 stays as
    // released. That the rebuilt view still reads every shipped line collection is
    // TestAuditLogParents' (server/report_audit_log_test.go), which runs on the view.
    it('rebuilds the audit log view in 2100000048 with the order lines and the purchase order sends', () => {
        expect(listRows(AUDIT, 'LINES').map(row => row[0])).not.toContain(
            'books_purchase_order_lines'
        )
        expect(listRows(AUDIT, 'SEND_PARENTS').map(row => row[0])).not.toContain('purchase_order')
        const source = sourceOf(PURCHASE_ORDERS)
        expect(source).toMatch(
            /\[\s*'books_purchase_order_lines',\s*'books_purchase_orders',\s*'purchase_order'\s*\]/
        )
        expect(source).toMatch(/\[\s*'purchase_order',\s*'books_purchase_orders'\s*\]/)
        const created = source.indexOf("name: 'books_purchase_order_lines'")
        const rebuilt = source.search(/viewQuery\s*=|viewQuery:/)
        expect(created).toBeGreaterThan(-1)
        expect(rebuilt, 'the rebuild sets the view query after the lines exist').toBeGreaterThan(
            created
        )
        expect(source).toContain("findCollectionByNameOrId('books_audit_log')")
    })

    // Inventory-adjust spec §4: one migration, 2100000049, creates the three bin
    // collections, after the audit view, which reads none of them.
    it('holds the bins at 2100000049, the one migration that creates the three bin collections', () => {
        expect(MIGRATIONS.filter(file => prefixOf(file) === '2100000049')).toEqual([BINS])
        for (const collection of ['books_bins', 'books_bin_stock', 'books_bin_transfers']) {
            expect(creatorsOf(collection), collection).toEqual([BINS])
            expect(auditLineCollections()).not.toContain(collection)
        }
        expect(numberOf(BINS)).toBeGreaterThan(numberOf(AUDIT))
    })
})
