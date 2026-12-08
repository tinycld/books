import type PocketBase from 'pocketbase'
import { ClientResponseError } from 'pocketbase'
import { AP_AGING_SEED } from './lib/ap-aging-fixture'
import {
    APPLY_CREDIT_INVOICES,
    APPLY_CREDIT_MEMOS,
    APPLY_CREDIT_SEED,
    CREDIT_MEMO_APPLICATIONS,
} from './lib/apply-credit-fixture'
import { AR_AGING_SEED } from './lib/ar-aging-fixture'
import { ATTACHMENT_SEED_FILES } from './lib/attachment-seed-files'
import { ATTACHMENTS, SEED_ATTACHMENT_IDS } from './lib/attachments-fixture'
import { BANK_SEED } from './lib/bank-connection-fixture'
import { DEPOSIT_SEED } from './lib/bank-deposit-fixture'
import { BANK_IMPORT_SEED_STATEMENT } from './lib/bank-import-mapping-fixture'
import { BILL_LINES, BILL_SEED_IDS, BILLS } from './lib/bill-form-fixture'
import { COMPANY_SETTINGS } from './lib/books-settings-fixture'
import {
    CREDIT_MEMO_LINES,
    CREDIT_MEMO_SEED_DRAFT_ID,
    CREDIT_MEMO_SEED_IDS,
    CREDIT_MEMOS,
} from './lib/credit-memo-form-fixture'
import { CUSTOMER_BALANCE_SEED } from './lib/customer-balance-fixture'
import { CUSTOMERS } from './lib/customer-form-fixture'
import { CUSTOMER_PAGE_CONTACTS } from './lib/customer-page-fixture'
import { dueDateFor } from './lib/document-dates'
import {
    CONVERTED_INVOICE,
    CONVERTED_INVOICE_LINES,
    ESTIMATE_LINES,
    ESTIMATE_SEED_IDS,
    ESTIMATES,
} from './lib/estimate-form-fixture'
import {
    DECLINE_ESTIMATE_LINES,
    DECLINE_ESTIMATES,
    DECLINE_RESPONSES,
} from './lib/estimate-public-link-fixture'
import { EXPENSE_LINES, EXPENSE_SEED_IDS, EXPENSES } from './lib/expense-form-fixture'
import { EXPENSES_BY_VENDOR_SEED } from './lib/expenses-by-vendor-fixture'
import { FIXTURE_BOOK_ID } from './lib/fixture-book'
import { REVIEW_SEED_STATEMENT } from './lib/for-review-fixture'
import {
    GENERAL_LEDGER_LONG_SECTION,
    GENERAL_LEDGER_PARTY_SEED,
} from './lib/general-ledger-fixture'
import {
    adjustmentLinesOf,
    adjustmentOf,
    BIN_IDS,
    BIN_TRANSFERS,
    BINS,
    INVENTORY_ITEMS,
    INVENTORY_PRINTER,
    type InventoryItemRecord,
    inventoryItem,
    NO_BIN,
    SEED_ADJUSTMENT_IDS,
    SEED_RECEIPTS,
} from './lib/inventory-adjust-fixture'
import {
    BUBBLE_MAILERS,
    REPORT_BINS_ADDED,
    SEED_MAILERS_TRANSFER,
    SEED_PRINTER_DEFAULT_BIN,
} from './lib/inventory-reports-fixture'
import {
    CUSTOMER_TERMS_PATCHES,
    INVOICE_IDS,
    INVOICE_LINES,
    INVOICE_PRODUCTS,
    INVOICE_SEED_IDS,
    INVOICES,
} from './lib/invoice-form-fixture'
import { JOURNAL_SEED } from './lib/journal-entries-fixture'
import { BILL_PAYMENT_SEED, PAY_BILLS_SEED_BILLS } from './lib/pay-bills-fixture'
import { BUNDLE_ITEMS, PRODUCTS } from './lib/products-services-fixture'
import { PURCHASE_LIST_SEED } from './lib/purchase-lists-fixture'
import {
    PURCHASE_ORDER_BILLS,
    PURCHASE_ORDER_IDS,
    PURCHASE_ORDER_LINES,
    PURCHASE_ORDERS,
} from './lib/purchase-orders-fixture'
import { PAYMENT_SEED } from './lib/receive-payment-fixture'
import { RECONCILE_SEED } from './lib/reconcile-fixture'
import { RECONCILIATION_REPORT_SEED } from './lib/reconciliation-report-fixture'
import {
    REFUND_FROM_ACCOUNTS,
    REFUND_RECEIPT_IDS,
    REFUND_RECEIPT_LINES,
    REFUND_RECEIPT_SEED_DRAFT_ID,
    REFUND_RECEIPTS,
    REFUND_SEED_CREDIT_MEMO,
    REFUND_SEED_CREDIT_MEMO_LINES,
    REFUND_SEED_PAYOUT,
    REFUND_SEED_PAYOUT_LINES,
    type RefundReceiptLineRecord,
    type RefundReceiptRecord,
} from './lib/refund-receipt-form-fixture'
import { REPORT_1099_SEED } from './lib/report-1099-fixture'
import { SALES_LIST_SEED_DRAFTS } from './lib/sales-lists-fixture'
import {
    DEPOSIT_ACCOUNTS,
    SALES_RECEIPT_IDS,
    SALES_RECEIPT_LINES,
    SALES_RECEIPT_SEED_DRAFT_ID,
    SALES_RECEIPT_SEED_IDS,
    SALES_RECEIPTS,
} from './lib/sales-receipt-form-fixture'
import { SALES_REPORTS_SEED } from './lib/sales-reports-fixture'
import {
    SALES_TAX_DOCUMENTS,
    SALES_TAX_LIABILITY_VOID_TARGET,
    type SalesDocumentFixture,
    salesTaxLiabilitySeedMemo,
} from './lib/sales-tax-liability-fixture'
import { SECOND_BOOK, SECOND_BOOK_CUSTOMER } from './lib/second-book-fixture'
import { SEED_ACCOUNTS } from './lib/seed-accounts'
import { STATEMENT_SEED } from './lib/statements-fixture'
import {
    CUSTOMER_TAX_PATCHES,
    TAX_AGENCIES,
    TAX_GROUPS,
    TAX_IDS,
    TAX_RATE_ROWS,
    TAX_RATES,
} from './lib/tax-rates-fixture'
import { TRANSFER_SEED } from './lib/transfer-fixture'
import { PRIOR_YEAR_SEED } from './lib/trial-balance-fixture'
import { ACCOUNT_BOXES, VENDOR_1099_PATCHES } from './lib/vendor-1099-fixture'
import { VENDOR_BALANCE_SEED } from './lib/vendor-balance-fixture'
import {
    VENDOR_CREDIT_APPLICATIONS,
    VENDOR_CREDIT_LINES,
    VENDOR_CREDIT_SEED_APPLICATION_IDS,
    VENDOR_CREDIT_SEED_BILL,
    VENDOR_CREDIT_SEED_IDS,
    VENDOR_CREDITS,
} from './lib/vendor-credit-form-fixture'
import { VENDORS } from './lib/vendor-form-fixture'
import { VENDOR_PAGE_CONTACTS } from './lib/vendor-page-fixture'
import {
    linesOfRefund,
    REFUND_ACCOUNTS,
    refundCreditById,
    VENDOR_REFUND_SEED_CREDIT_IDS,
    VENDOR_REFUND_SEED_CREDIT_LINE,
    VENDOR_REFUND_SEED_IDS,
    VENDOR_REFUNDS,
} from './lib/vendor-refund-fixture'
import { WRITE_OFF_INVOICES, WRITE_OFF_SEED, WRITE_OFFS } from './lib/write-off-fixture'
import type { BooksInvoices, BooksPartyContacts } from './types'

// Seed function invoked by core/scripts/seed-db.ts with a superuser `pb` and
// the seeded user. Entries are posted through the same update the app makes,
// so the server's posting hook validates them, numbers them and fills the
// balance rows. The superuser may attribute them to the seeded user.

// Structural mirror of core's SeedContext (core/lib/packages/config-types.ts).
// mode is optional so the seed still runs on a core that does not pass it.
interface SeedContext {
    user: { id: string; email: string; name: string }
    mode?: 'test' | 'demo'
}

const SEED_BUSINESS_NAME = 'Hartwell Supply Co.'
// The Company address, which a new purchase order's Ship to starts with (purchase order
// spec §3.3) after the business name, as the purchase orders fixture's DEFAULT_SHIP_TO.
const SEED_BUSINESS_ADDRESS = COMPANY_SETTINGS.address

// [account key, debit, credit] in cents
type SeedLine = [string, number, number]

interface SeedEntry {
    day: string
    memo: string
    lines: SeedLine[]
    post: boolean
}

const ENTRIES: SeedEntry[] = [
    {
        day: '01-02',
        memo: 'Owner investment',
        lines: [
            ['checking', 2500000, 0],
            ['equity', 0, 2500000],
        ],
        post: true,
    },
    {
        day: '01-05',
        memo: 'January rent',
        lines: [
            ['rent', 180000, 0],
            ['checking', 0, 180000],
        ],
        post: true,
    },
    {
        day: '01-20',
        memo: 'Consulting for Acme',
        lines: [
            ['receivable', 450000, 0],
            ['consulting', 0, 450000],
        ],
        post: true,
    },
    {
        day: '02-03',
        memo: 'Laptop',
        lines: [
            ['equipment', 210000, 0],
            ['card', 0, 210000],
        ],
        post: true,
    },
    {
        day: '02-10',
        memo: 'Design tool subscription',
        lines: [
            ['design-tools', 4900, 0],
            ['card', 0, 4900],
        ],
        post: false,
    },
]

function isoDay(date: Date): string {
    const pad = (value: number) => String(value).padStart(2, '0')
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

// A request that posts a draft must state the revision it saw (server/revision.go). The seed
// reads it just before the post: nothing else writes while it runs.
async function postSeedDraft(pb: PocketBase, entryId: string, userId: string): Promise<void> {
    const entries = pb.collection('books_journal_entries')
    const { revision } = await entries.getOne<{ revision: number }>(entryId, { fields: 'revision' })
    await entries.update(entryId, { status: 'posted', posted_by: userId, revision: revision + 1 })
}

// As postSeedDraft, for a sales document: the line creates before the post each
// increased the draft's revision.
async function postSeedDocument(
    pb: PocketBase,
    collection:
        | 'books_invoices'
        | 'books_sales_receipts'
        | 'books_credit_memos'
        | 'books_refund_receipts'
        | 'books_bills'
        | 'books_expenses'
        | 'books_vendor_credits',
    id: string,
    userId: string
): Promise<void> {
    const documents = pb.collection(collection)
    const { revision } = await documents.getOne<{ revision: number }>(id, { fields: 'revision' })
    await documents.update(id, { status: 'posted', posted_by: userId, revision: revision + 1 })
}

// The first day of the latest month on or before today whose month number is the fiscal start.
function fiscalYearStart(today: Date, startMonth: number): string {
    const year = today.getMonth() + 1 >= startMonth ? today.getFullYear() : today.getFullYear() - 1
    return isoDay(new Date(year, startMonth - 1, 1))
}

// Books declares terms (manifest.ts), so the app holds Books closed until the owner
// accepts them. The seeded book is for use and for e2e, so the seeded owner accepts
// the current version here, as the terms screen would. The version comes from the
// registry, which the server's boot sync wrote from the manifest. A second seed run
// finds the terms accepted and writes nothing.
async function acceptSeedTerms(pb: PocketBase, ownerId: string): Promise<void> {
    const registry = await pb
        .collection('pkg_registry')
        .getFirstListItem<{ terms_version: string; terms_accepted_version: string }>(
            pb.filter('slug = {:slug}', { slug: 'books' })
        )
    if (registry.terms_version === '') return
    if (registry.terms_accepted_version === registry.terms_version) return
    await pb.collection('pkg_terms_decisions').create({
        pkg: 'books',
        terms_version: registry.terms_version,
        decision: 'accepted',
        user: ownerId,
    })
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

// Fixture rows carry FIXTURE_BOOK_ID, a book that only the unit tests know, and the
// server refuses a book that does not exist. A row sent with no book is filed under
// the install's one book (server/book_scope.go), so the seed drops the fixture's book
// from every request body.
export function withoutFixtureBook(body: unknown): unknown {
    if (typeof FormData !== 'undefined' && body instanceof FormData) {
        if (body.get('book') === FIXTURE_BOOK_ID) body.delete('book')
        return body
    }
    if (!isRecord(body) || body.book !== FIXTURE_BOOK_ID) return body
    const { book: _book, ...rest } = body
    return rest
}

function dropFixtureBook(pb: PocketBase): () => void {
    const before = pb.beforeSend
    pb.beforeSend = async (url, options) => {
        const sent = before ? await before(url, options) : {}
        const next = sent.options ?? options
        return { url: sent.url ?? url, options: { ...next, body: withoutFixtureBook(next.body) } }
    }
    return () => {
        pb.beforeSend = before
    }
}

export default async function seed(pb: PocketBase, ctx: SeedContext): Promise<void> {
    const restore = dropFixtureBook(pb)
    try {
        await seedBook(pb, ctx)
        await seedSecondBook(pb, ctx)
    } finally {
        restore()
    }
}

// The settings row of a book, which the server makes in the same create as the book.
async function bookSettingsId(pb: PocketBase, book: string): Promise<string> {
    const row = await pb
        .collection('books_settings')
        .getFirstListItem<{ id: string }>(pb.filter('book = {:b}', { b: book }))
    return row.id
}

// The settings row of the oldest book: the e2e and demo book that the migration makes.
export async function firstBookSettingsId(pb: PocketBase): Promise<string> {
    const { items } = await pb
        .collection('books_books')
        .getList<{ id: string }>(1, 1, { sort: 'created' })
    const first = items[0]
    if (!first) throw new Error('seed: the install has no book')
    return bookSettingsId(pb, first.id)
}

// Last, because a row sent with no book is filed under the install's one book
// (server/book_scope.go): every earlier create must see one book only. Test mode only,
// because the demo shows one business, and the e2e specs need a second book to check
// the switcher and that two books stay separate.
export async function seedSecondBook(pb: PocketBase, ctx: SeedContext): Promise<void> {
    if (ctx.mode === 'demo') return
    await pb.collection('books_books').create({
        id: SECOND_BOOK.id,
        slug: SECOND_BOOK.slug,
        name: SECOND_BOOK.name,
        default_level: 'none',
        archived: false,
        sort: 1,
    })
    // Setup is complete, so the second book opens on its dashboard, not on its setup.
    await pb.collection('books_settings').update(await bookSettingsId(pb, SECOND_BOOK.id), {
        business_name: SECOND_BOOK.business_name,
        setup_started: true,
        setup_completed: true,
    })
    await pb.collection('books_customers').create({ ...SECOND_BOOK_CUSTOMER, book: SECOND_BOOK.id })
}

async function seedBook(pb: PocketBase, ctx: SeedContext): Promise<void> {
    await acceptSeedTerms(pb, ctx.user.id)
    const settingsId = await firstBookSettingsId(pb)
    // The settings row is not seeded from the fixture: it holds fake user ids and
    // setup_completed: true, which would hide the setup card the setup e2e opens.
    // The settings row keeps setup_started and setup_completed false, so the seeded book (which already has accounts) shows the wizard's populated-book path.
    // The business name is required to save the Company form, and reports and the customer
    // pages print it. It is seeded so no e2e has to write it: specs on parallel workers read it.
    // The address is seeded for the same reason: a new purchase order's Ship to reads it.
    await pb.collection('books_settings').update(settingsId, {
        business_name: SEED_BUSINESS_NAME,
        address: SEED_BUSINESS_ADDRESS,
    })
    const year = new Date().getFullYear()
    const ids = new Map<string, string>()
    const accountIds = new Map<string, string>()
    for (const account of SEED_ACCOUNTS) {
        const created = await pb.collection('books_accounts').create({
            name: account.name,
            number: account.number,
            type: account.type,
            detail_type: account.detail_type,
            parent: account.parent ? ids.get(account.parent) : '',
        })
        ids.set(account.key, created.id)
        accountIds.set(account.number, created.id)
    }
    // The server ships an empty prefix; the list shows numbers as "JE-n", so every seeded post takes it.
    await pb.collection('books_doc_sequences').update('booksseqjournal', { prefix: 'JE-' })
    for (const entry of ENTRIES) {
        const created = await pb.collection('books_journal_entries').create({
            date: `${year}-${entry.day}`,
            memo: entry.memo,
            status: 'draft',
            doc_type: 'journal',
            origin: 'manual',
            created_by: ctx.user.id,
        })
        for (const [position, [key, debit, credit]] of entry.lines.entries()) {
            await pb.collection('books_journal_lines').create({
                entry: created.id,
                account: ids.get(key),
                debit,
                credit,
                position,
            })
        }
        if (entry.post) {
            await postSeedDraft(pb, created.id, ctx.user.id)
        }
    }
    await seedRegisterEntries(pb, ctx, ids)
    await seedJournalEntries(pb, ctx, ids)
    // Two years back, so the Trial Balance folds it onto Retained earnings.
    await postEntry(pb, ctx, ids, {
        date: `${year - PRIOR_YEAR_SEED.yearsAgo}-${PRIOR_YEAR_SEED.day}`,
        memo: PRIOR_YEAR_SEED.memo,
        lines: PRIOR_YEAR_SEED.lines,
    })
    await seedTransfer(pb, ctx, accountIds)
    await seedBanking(pb, ctx, accountIds)
    const customerIds = await seedCustomers(pb)
    await seedVendors(pb, accountIds)
    await seedPartyEntries(pb, ctx, ids, customerIds)
    await seedLongSection(pb, ctx, ids)
    await seedProducts(pb, accountIds)
    await seed1099(pb, accountIds)
    await seedSalesTax(pb, accountIds, customerIds)
    const invoiceIds = await seedInvoices(pb, ctx, customerIds)
    await seedPayments(pb, ctx, accountIds, customerIds)
    await seedCreditMemos(pb, ctx, customerIds, invoiceIds)
    const salesReceiptIds = await seedSalesReceipts(pb, ctx, accountIds, customerIds)
    // After the earlier seeded documents, so they keep their numbers.
    await seedSalesTaxLiability(pb, ctx, accountIds, customerIds)
    await retireSeededTax(pb)
    await seedEstimates(pb, customerIds)
    await seedSalesListDrafts(pb, accountIds, customerIds)
    await seedPartyContacts(pb, customerIds)
    await seedVendorContacts(pb)
    await seedDeclinedEstimates(pb, customerIds)
    const billIds = await seedBills(pb, ctx, accountIds)
    // The orders have their own sequence, so no other seeded number moves.
    await seedPurchaseOrders(pb, ctx, accountIds)
    await seedBillPayments(pb, ctx, accountIds)
    const expenseIds = await seedExpenses(pb, ctx, accountIds)
    const creditIds = await seedVendorCredits(pb, ctx, accountIds)
    await seedVendorCreditApplications(pb, ctx, accountIds, creditIds)
    await seedVendorRefunds(pb, ctx, accountIds)
    // After the earlier purchase seeds, so they keep their numbers.
    await seedPurchaseListRows(pb, accountIds, ctx.user.id)
    await seedAttachments(pb, ctx, billIds, expenseIds)
    // Last among the document seeds, so the earlier seeded documents keep their numbers.
    await seedCustomerBalance(pb, ctx, ids, customerIds)
    await seedSalesReports(pb, ctx, accountIds, customerIds)
    // After the earlier document seeds, so the seeded documents keep their numbers.
    await seedRefundReceipts(pb, ctx, accountIds, customerIds, salesReceiptIds)
    // After the refund receipts, so every earlier seeded invoice keeps its number.
    await seedWriteOffs(pb, ctx, accountIds, customerIds)
    // The A/R Aging rows, last among the document seeds so the earlier seeded documents
    // keep their numbers. Unit p3-vendor-pages also edits this file: keep both blocks.
    await seedArAging(pb, ctx, accountIds, customerIds)
    // After the A/R Aging rows, so every earlier seeded document keeps its number.
    await seedApplyCredit(pb, ctx, customerIds)
    // The A/P Aging rows (plan decision D2): after the apply credit seed, so every earlier
    // seeded document keeps its number, and before the bank match seed, which must see
    // every seeded document.
    await seedApAging(pb, ctx, accountIds)
    // The Vendor Balance rows (plan D2, D3): after the A/P Aging rows, whose bill post makes
    // the Accounts payable account, and before the bank match seed. They are journal entries
    // only, so no document number moves.
    await seedVendorBalance(pb, ctx, accountIds)
    // The Expenses by Vendor row (plan D5): a journal entry only, so no document number
    // moves, and before the bank match seed.
    await seedExpensesByVendor(pb, ctx, accountIds)
    // The 1099 report rows (plan D5): a journal entry, then one card expense, which takes
    // the next expense number after every earlier seeded expense; before the bank match
    // seed, which must see every seeded document.
    await seedForm1099(pb, ctx, accountIds)
    // Two sales receipts and a deposit of one of them (bank deposit spec §4.6): after
    // every other document seed, so the earlier seeded receipts keep their numbers, and
    // before the bank match seed, which must see every seeded document.
    await seedDeposits(pb, ctx, accountIds, salesReceiptIds)
    // The bills of the purchase orders (purchase order spec §4 seed), then the Close of
    // 1002: after every other bill seed, so every earlier seeded bill keeps its number, and
    // before the bank match seed, which must see every seeded document.
    await seedPurchaseOrderBills(pb, ctx, accountIds)
    // The bins, Inventory items, scanner bills and inventory adjustments (inventory-adjust
    // spec §4 Seed): after every other bill seed, so every earlier seeded bill and
    // adjustment keeps its number, and before the bank match seed, which must see every
    // seeded document.
    await seedInventory(pb, ctx, accountIds)
    // After every document seed, so its check that each of its two statement lines has
    // exactly one suggestion sees every seeded document (the review statement is imported
    // before any document posts). Its categorization posts one journal entry, last, so no
    // earlier seeded document number moves.
    await seedBankMatch(pb, ctx, accountIds)
    // Journal entries on 1010 Business Savings against 3000 Owner's Equity only, after the
    // bank match seed, so no document number and no income figure moves.
    await seedReconcile(pb, ctx, accountIds)
    // Entries on 2100 Company Card against 3000 Owner's Equity only, on August days no e2e
    // spec reads, and two finished reconciliations of 2100.
    await seedReconciliationReport(pb, ctx, accountIds)
    // Two unsent statements; a statement posts nothing, so no seeded figure moves.
    await seedStatements(pb, customerIds)
    // Created active and deactivated last, because the app makes an account
    // inactive by updating it, and the vendor and product guards refuse a row
    // that names an inactive account when it is saved.
    for (const account of SEED_ACCOUNTS.filter(a => a.inactive)) {
        const id = ids.get(account.key)
        if (id === undefined) throw new Error(`seed: account ${account.key} was not created`)
        await pb.collection('books_accounts').update(id, { inactive: true })
    }
    // The demo opens on a finished book, so its visitors skip the setup
    // wizard; e2e keeps it unfinished, because the setup specs start there. Last,
    // because completing setup adds a retained-earnings account when the chart
    // has none, and the seeded chart must be in place first.
    if (ctx.mode === 'demo') {
        await pb
            .collection('books_settings')
            .update(settingsId, { setup_started: true, setup_completed: true })
    }
}

// The columns a seed sends: form, fields and the autodates are the server's.
export function seedValues<
    Row extends { form: string; fields: unknown; created: string; updated: string },
>(row: Row): Omit<Row, 'form' | 'fields' | 'created' | 'updated'> {
    const { form: _form, fields: _fields, created: _created, updated: _updated, ...values } = row
    return values
}

// Top-level customers first, so each sub-customer's parent exists when it is
// created. The fixture ids hold `_`, which a PocketBase id refuses, so the
// server assigns ids and `parent` is mapped from fixture id to created id.
// A fixture row has no name_key or sort_key (CustomerFixtureRecord omits them),
// so the seed never sends them: the server's guard sets both.
export async function seedCustomers(pb: PocketBase): Promise<Map<string, string>> {
    const ids = new Map<string, string>()
    const topLevelFirst = [
        ...CUSTOMERS.filter(c => c.parent === ''),
        ...CUSTOMERS.filter(c => c.parent !== ''),
    ]
    for (const { id, parent, ...row } of topLevelFirst) {
        const parentId = parent ? ids.get(parent) : ''
        if (parentId === undefined) {
            throw new Error(`seed: the parent ${parent} of customer ${id} was not created first`)
        }
        const created = await pb
            .collection('books_customers')
            .create({ ...seedValues(row), parent: parentId })
        ids.set(id, created.id)
    }
    for (const { id, terms } of CUSTOMER_TERMS_PATCHES) {
        const customerId = ids.get(id)
        if (customerId === undefined) {
            throw new Error(`seed: terms name customer ${id}, which was not created`)
        }
        await pb.collection('books_customers').update(customerId, { terms })
    }
    return ids
}

// The fixture ids are valid PocketBase ids, so the seed sends them. A fixture
// row names its default expense account by number; `accountIds` maps the
// number to the created account's id. A number with no account is a fixture
// bug, so it throws before the create.
export async function seedVendors(pb: PocketBase, accountIds: Map<string, string>): Promise<void> {
    for (const vendor of VENDORS) {
        const { expense_account_number: number, ...row } = vendor
        const accountId = number ? accountIds.get(number) : ''
        if (accountId === undefined) {
            throw new Error(
                `seed: vendor ${vendor.id} names account ${number}, which was not created`
            )
        }
        await pb
            .collection('books_vendors')
            .create({ ...seedValues(row), expense_account: accountId })
    }
}

// The created account's id for a fixture account number ('' for none). A
// number with no account is a fixture bug, so it throws before the create.
// `owner` names the fixture row in the error ("product <id>", "bill line <id>").
function seededAccountId(accountIds: Map<string, string>, number: string, owner: string): string {
    const accountId = number ? accountIds.get(number) : ''
    if (accountId === undefined) {
        throw new Error(`seed: ${owner} names account ${number}, which was not created`)
    }
    return accountId
}

// The fixture ids are valid PocketBase ids, so the seed sends them; `currency`
// is the server's. Every product is created active, then its bundle rows, and
// the inactive products are made inactive last: the item guard refuses a row
// whose product is inactive when the row is created, so rows come first. The
// invoice products (the Discount service a percent line names) come after.
export async function seedProducts(pb: PocketBase, accountIds: Map<string, string>): Promise<void> {
    for (const product of [...PRODUCTS, ...INVOICE_PRODUCTS]) {
        const {
            income_account_number: income,
            expense_account_number: expense,
            currency: _currency,
            inactive: _inactive,
            ...row
        } = product
        const income_account = seededAccountId(accountIds, income, `product ${product.id}`)
        const expense_account = seededAccountId(accountIds, expense, `product ${product.id}`)
        await pb
            .collection('books_products')
            .create({ ...seedValues(row), income_account, expense_account, inactive: false })
    }
    for (const { id, bundle, product, quantity, position } of BUNDLE_ITEMS) {
        await pb
            .collection('books_bundle_items')
            .create({ id, bundle, product, quantity, position })
    }
    for (const product of PRODUCTS.filter(p => p.inactive)) {
        await pb.collection('books_products').update(product.id, { inactive: true })
    }
}

// The vendors are created by seedVendors from the vendor-form fixture, so the
// 1099 columns are written after, by update, as a person would set them on a
// vendor and an account that already exist. `accountIds` maps a seed account
// number to the created account's id.
export async function seed1099(pb: PocketBase, accountIds: Map<string, string>): Promise<void> {
    for (const { number, form_1099_box } of ACCOUNT_BOXES) {
        if (form_1099_box === '') continue
        const id = accountIds.get(number)
        if (id === undefined) {
            throw new Error(`seed: 1099 box names account ${number}, which was not created`)
        }
        await pb.collection('books_accounts').update(id, { form_1099_box })
    }
    for (const patch of VENDOR_1099_PATCHES) {
        const { id, ...columns } = patch
        await pb.collection('books_vendors').update(id, columns)
    }
}

// The fixture ids are valid PocketBase ids, so the seed sends them. Every
// agency, rate and group is created active (rates first, so each group's
// components exist): the rate guard refuses a rate whose agency is inactive,
// and the document guard refuses a document under an inactive rate, so the
// sales tax liability documents under Retired rate and Old county rate post
// first. retireSeededTax makes the fixture's inactive rows inactive after them.
// `accountIds` maps a seed account number to the created account's id;
// `customerIds` maps a customer-form fixture id to the created customer's id.
export async function seedSalesTax(
    pb: PocketBase,
    accountIds: Map<string, string>,
    customerIds: Map<string, string>
): Promise<void> {
    for (const { id, name, account_number } of TAX_AGENCIES) {
        const account = accountIds.get(account_number)
        if (account === undefined) {
            throw new Error(
                `seed: tax agency ${id} names account ${account_number}, which was not created`
            )
        }
        await pb.collection('books_tax_agencies').create({ id, name, inactive: false, account })
    }
    for (const row of TAX_RATE_ROWS) {
        const { id, type, name, rate_ppm, agency, components, is_default } = row
        await pb.collection('books_tax_rates').create({
            id,
            type,
            name,
            rate_ppm,
            agency,
            components,
            is_default,
            inactive: false,
        })
    }
    // Customers are created before the tax rows exist, so their tax columns are
    // written after, by update, as a person would set them.
    for (const { id, ...columns } of CUSTOMER_TAX_PATCHES) {
        const customerId = customerIds.get(id)
        if (customerId === undefined) {
            throw new Error(`seed: tax columns name customer ${id}, which was not created`)
        }
        await pb.collection('books_customers').update(customerId, columns)
    }
}

// The memo of a seeded invoice names its INVOICE_IDS key, so a spec finds it.
function seedInvoiceMemo(id: string): string {
    const key = Object.entries(INVOICE_IDS).find(([, value]) => value === id)?.[0]
    if (key === undefined) throw new Error(`seed: invoice ${id} is not in INVOICE_IDS`)
    return `Seed invoice ${key}`
}

type SeedInvoiceFixture = (typeof INVOICES)[number]

// The header columns a seeded invoice sends. `id` is sent only when the seed keeps a
// fixture id; `tax_rate` is left out for an invoice with no sales tax.
type SeedInvoiceHeader = Pick<
    SeedInvoiceFixture,
    'date' | 'due_date' | 'terms' | 'message' | 'memo' | 'bill_to' | 'email'
> & { id?: string; customer: string; tax_rate?: string }

type SeedInvoiceLine = Pick<
    (typeof INVOICE_LINES)[number],
    | 'position'
    | 'kind'
    | 'product'
    | 'description'
    | 'quantity'
    | 'rate'
    | 'percent_ppm'
    | 'taxable'
>

// Creates and posts one invoice through the same writes the invoice form makes: create
// the draft, create its lines, then post it, so the server numbers it, computes every
// amount and writes the journal entry. The amounts and totals are the server's, so none
// is sent. Returns the created invoice's id.
async function createSeedInvoice(
    pb: PocketBase,
    ctx: SeedContext,
    header: SeedInvoiceHeader,
    lines: readonly SeedInvoiceLine[]
): Promise<string> {
    const created = await pb.collection('books_invoices').create({ ...header, status: 'draft' })
    for (const line of lines) {
        await pb.collection('books_invoice_lines').create({
            invoice: created.id,
            position: line.position,
            kind: line.kind,
            product: line.product,
            description: line.description,
            quantity: line.quantity,
            rate: line.rate,
            percent_ppm: line.percent_ppm,
            taxable: line.taxable,
        })
    }
    await postSeedDocument(pb, 'books_invoices', created.id, ctx.user.id)
    return created.id
}

// Posts the INVOICE_SEED_IDS fixture invoices, in order, through
// createSeedInvoice, so the server numbers each (1001, 1002, 1003 here, not the
// fixture's numbers). Each takes the Denver combined group (spec §4.6); its
// fixture date keeps it out of the General Ledger's fixed seed days. The product
// fixture ids are valid PocketBase ids and are sent as-is; `customerIds` maps a
// customer-form fixture id to the created customer's id. Returns the created id
// of each fixture invoice, by its fixture id, for the documents that name one
// (seedCreditMemos).
export async function seedInvoices(
    pb: PocketBase,
    ctx: SeedContext,
    customerIds: Map<string, string>
): Promise<Map<string, string>> {
    const invoiceIds = new Map<string, string>()
    for (const id of INVOICE_SEED_IDS) {
        const fixture = INVOICES.find(row => row.id === id)
        if (fixture === undefined) throw new Error(`seed: invoice ${id} is not in INVOICES`)
        const customer = customerIds.get(fixture.customer)
        if (customer === undefined) {
            throw new Error(
                `seed: invoice ${id} names customer ${fixture.customer}, which was not created`
            )
        }
        const header = {
            customer,
            date: fixture.date,
            due_date: fixture.due_date,
            terms: fixture.terms,
            tax_rate: TAX_IDS.denverCombined,
            message: fixture.message,
            memo: seedInvoiceMemo(id),
            bill_to: fixture.bill_to,
            email: fixture.email,
        }
        const lines = INVOICE_LINES.filter(row => row.invoice === id)
        invoiceIds.set(id, await createSeedInvoice(pb, ctx, header, lines))
    }
    return invoiceIds
}

// The write-off seed (write-off spec §4.5, WRITE_OFF_SEED): Delta Freight Partners'
// invoice of 2026-10-03, $215.50 with no sales tax, created with its fixture id and posted
// through createSeedInvoice, then written off whole on 2026-11-10 to 6050 Bad debts
// through the dialog's one write: a posted books_write_offs create with the fixture's id.
// The server numbers both, posts the write-off's entry and lowers the invoice's balance.
// The seed sends posted_by itself because the server stamps no poster for a superuser.
// No General Ledger, Journal, Trial Balance, Profit and Loss, Balance Sheet, Customer
// Balance or sales report spec reads Delta Freight Partners, 6050 or either day as a
// total. `accountIds` maps a seed account number to the created account; `customerIds`
// maps a customer-form fixture id to the created customer.
export async function seedWriteOffs(
    pb: PocketBase,
    ctx: SeedContext,
    accountIds: Map<string, string>,
    customerIds: Map<string, string>
): Promise<void> {
    const invoice = WRITE_OFF_INVOICES.find(row => row.id === WRITE_OFF_SEED.invoice)
    const writeOff = WRITE_OFFS.find(row => row.id === WRITE_OFF_SEED.writeOff)
    if (invoice === undefined || writeOff === undefined) {
        throw new Error('seed: WRITE_OFF_SEED names no invoice or write-off of the fixture')
    }
    const customer = customerIds.get(invoice.customer)
    if (customer === undefined) {
        throw new Error(
            `seed: write-off invoice ${invoice.id} names customer ${invoice.customer}, which was not created`
        )
    }
    const badDebts = accountIds.get('6050')
    if (badDebts === undefined) throw new Error('seed: account 6050 Bad debts was not created')
    const header = {
        id: invoice.id,
        customer,
        date: invoice.date,
        due_date: invoice.due_date,
        terms: invoice.terms,
        message: invoice.message,
        memo: invoice.memo,
        bill_to: invoice.bill_to,
        email: invoice.email,
    }
    const invoiceId = await createSeedInvoice(pb, ctx, header, [
        untaxedSeedLine(invoice.memo, invoice.total),
    ])
    await pb.collection('books_write_offs').create({
        id: writeOff.id,
        invoice: invoiceId,
        date: writeOff.date,
        account: badDebts,
        amount: invoice.total,
        memo: writeOff.memo,
        status: 'posted',
        posted_by: ctx.user.id,
    })
}

// Creates a fixture credit memo as a draft with its lines, through the writes
// the credit memo form makes: the header, then its lines in order. The amounts
// and totals are the server's, so none is sent. `customerIds` maps a
// customer-form fixture id to the created customer's id; `invoiceIds` maps a
// fixture invoice id to the created invoice's id.
async function createSeedCreditMemo(
    pb: PocketBase,
    id: string,
    customerIds: Map<string, string>,
    invoiceIds: Map<string, string>
): Promise<string> {
    const fixture = CREDIT_MEMOS.find(row => row.id === id)
    if (fixture === undefined) throw new Error(`seed: credit memo ${id} is not in CREDIT_MEMOS`)
    const customer = customerIds.get(fixture.customer)
    if (customer === undefined) {
        throw new Error(
            `seed: credit memo ${id} names customer ${fixture.customer}, which was not created`
        )
    }
    const invoice = fixture.invoice === '' ? '' : invoiceIds.get(fixture.invoice)
    if (invoice === undefined) {
        throw new Error(
            `seed: credit memo ${id} names invoice ${fixture.invoice}, which was not seeded`
        )
    }
    const created = await pb.collection('books_credit_memos').create({
        customer,
        status: 'draft',
        date: fixture.date,
        bill_to: fixture.bill_to,
        email: fixture.email,
        tax_rate: fixture.tax_rate,
        message: fixture.message,
        memo: fixture.memo,
        invoice,
    })
    for (const line of CREDIT_MEMO_LINES.filter(row => row.credit_memo === id)) {
        await pb.collection('books_credit_memo_lines').create({
            credit_memo: created.id,
            position: line.position,
            kind: line.kind,
            product: line.product,
            description: line.description,
            quantity: line.quantity,
            rate: line.rate,
            percent_ppm: line.percent_ppm,
            taxable: line.taxable,
        })
    }
    return created.id
}

// Posts the CREDIT_MEMO_SEED_IDS memos (spec §4.6: the posted one names the
// seeded posted invoice of its customer, with Denver combined tax), so the
// server numbers each (1001 on a fresh book), writes its journal entry, its
// negative tax snapshot and its balance; then keeps CREDIT_MEMO_SEED_DRAFT_ID as
// a draft. Their fixture days (2026-11-10, 2026-11-16) are days no report spec
// reads.
export async function seedCreditMemos(
    pb: PocketBase,
    ctx: SeedContext,
    customerIds: Map<string, string>,
    invoiceIds: Map<string, string>
): Promise<void> {
    for (const id of CREDIT_MEMO_SEED_IDS) {
        const created = await createSeedCreditMemo(pb, id, customerIds, invoiceIds)
        await postSeedDocument(pb, 'books_credit_memos', created, ctx.user.id)
    }
    await createSeedCreditMemo(pb, CREDIT_MEMO_SEED_DRAFT_ID, customerIds, invoiceIds)
}

// Posts the PAYMENT_SEED payments (spec §4.5), in order, through the writes the payment
// form makes: create the draft payment, create its one application, then post it, so the
// server numbers each (1001, 1002 on a fresh book), writes its journal entry and lowers the
// invoice's balance. Each invoice is found by the memo seedInvoices gave it; `'total'` is
// that invoice's posted total. A payment has no revision field, so the post sends only the
// status and the poster. The deposit account resolves by its number in `accountIds`;
// `customerIds` maps the invoice's customer-form fixture id to the created customer's id.
export async function seedPayments(
    pb: PocketBase,
    ctx: SeedContext,
    accountIds: Map<string, string>,
    customerIds: Map<string, string>
): Promise<void> {
    for (const seedPayment of PAYMENT_SEED) {
        const fixture = INVOICES.find(row => row.id === seedPayment.invoice)
        const customer = fixture === undefined ? undefined : customerIds.get(fixture.customer)
        if (customer === undefined) {
            throw new Error(
                `seed: payment ${seedPayment.key} pays invoice ${seedPayment.invoice}, whose customer was not created`
            )
        }
        const invoice = await pb
            .collection('books_invoices')
            .getFirstListItem<{ id: string; total: number }>(
                pb.filter('memo = {:memo} && customer = {:customer} && status = "posted"', {
                    memo: seedInvoiceMemo(seedPayment.invoice),
                    customer,
                }),
                { fields: 'id,total' }
            )
        const depositTo = seededAccountId(
            accountIds,
            seedPayment.depositNumber,
            `payment ${seedPayment.key}`
        )
        const amount = seedPayment.amount === 'total' ? invoice.total : seedPayment.amount
        const created = await pb.collection('books_payments').create({
            customer,
            status: 'draft',
            date: seedPayment.date,
            payment_method: seedPayment.payment_method,
            reference_no: seedPayment.reference_no,
            deposit_to: depositTo,
            amount,
            memo: `Seed payment ${seedPayment.key}`,
        })
        await pb.collection('books_payment_applications').create({
            payment: created.id,
            invoice: invoice.id,
            amount,
            position: 0,
        })
        await pb
            .collection('books_payments')
            .update(created.id, { status: 'posted', posted_by: ctx.user.id })
    }
}

// The memo of a seeded sales receipt names its SALES_RECEIPT_IDS key, so a spec finds it.
function seedSalesReceiptMemo(id: string): string {
    const key = Object.entries(SALES_RECEIPT_IDS).find(([, value]) => value === id)?.[0]
    if (key === undefined) throw new Error(`seed: sales receipt ${id} is not in SALES_RECEIPT_IDS`)
    return `Seed sales receipt ${key}`
}

// Creates a fixture sales receipt as a draft with its lines, through the writes
// the receipt form makes. The fixture's deposit account id is a fixture id, so
// the account is resolved by its number; `customerIds` maps a customer-form
// fixture id to the created customer's id, and a walk-in receipt has none.
async function createSeedSalesReceipt(
    pb: PocketBase,
    accountIds: Map<string, string>,
    customerIds: Map<string, string>,
    id: string
): Promise<string> {
    const fixture = SALES_RECEIPTS.find(row => row.id === id)
    if (fixture === undefined) throw new Error(`seed: sales receipt ${id} is not in SALES_RECEIPTS`)
    const customer = fixture.customer === '' ? '' : customerIds.get(fixture.customer)
    if (customer === undefined) {
        throw new Error(
            `seed: sales receipt ${id} names customer ${fixture.customer}, which was not created`
        )
    }
    const number = DEPOSIT_ACCOUNTS.find(row => row.id === fixture.deposit_to)?.number
    const depositTo = number === undefined ? undefined : accountIds.get(number)
    if (depositTo === undefined) {
        throw new Error(
            `seed: sales receipt ${id} deposits to ${fixture.deposit_to}, which was not created`
        )
    }
    const created = await pb.collection('books_sales_receipts').create({
        customer,
        status: 'draft',
        date: fixture.date,
        tax_rate: fixture.tax_rate,
        payment_method: fixture.payment_method,
        reference_no: fixture.reference_no,
        deposit_to: depositTo,
        message: fixture.message,
        memo: seedSalesReceiptMemo(id),
        bill_to: fixture.bill_to,
        email: fixture.email,
    })
    for (const line of SALES_RECEIPT_LINES.filter(row => row.sales_receipt === id)) {
        await pb.collection('books_sales_receipt_lines').create({
            sales_receipt: created.id,
            position: line.position,
            kind: line.kind,
            product: line.product,
            description: line.description,
            quantity: line.quantity,
            rate: line.rate,
            percent_ppm: line.percent_ppm,
            taxable: line.taxable,
        })
    }
    return created.id
}

// Posts the SALES_RECEIPT_SEED_IDS fixture receipts in order (spec §4.6: Check
// to 1200 Undeposited funds with a customer, then a walk-in Cash sale to 1000),
// so the server numbers each, computes every amount and writes the journal
// entry; then keeps SALES_RECEIPT_SEED_DRAFT_ID a draft.
// Returns the created id of each posted fixture receipt, by its fixture id, for the
// documents that name one (seedRefundReceipts).
export async function seedSalesReceipts(
    pb: PocketBase,
    ctx: SeedContext,
    accountIds: Map<string, string>,
    customerIds: Map<string, string>
): Promise<Map<string, string>> {
    const salesReceiptIds = new Map<string, string>()
    for (const id of SALES_RECEIPT_SEED_IDS) {
        const created = await createSeedSalesReceipt(pb, accountIds, customerIds, id)
        await postSeedDocument(pb, 'books_sales_receipts', created, ctx.user.id)
        salesReceiptIds.set(id, created)
    }
    await createSeedSalesReceipt(pb, accountIds, customerIds, SALES_RECEIPT_SEED_DRAFT_ID)
    return salesReceiptIds
}

// The fixed id of the seeded deposit, so a capture or a spec reaches it.
export const SEED_DEPOSIT_ID = 'seeddeposit0001'

// Bank deposit spec §4.6: two sales receipts to 1200 Undeposited funds, each with the
// customer and the first untaxed product line of the first seeded sales receipt (so they
// enter the sales rows that receipt enters), then one deposit to 1000 Business Checking
// that holds the first receipt's 1200 line plus an other funds line on 4900. All dated the
// run day. The draft, its item and its line are written as superuser, then posted, so the
// server's deposit guards copy the item and post the entry. `salesReceiptIds` maps a
// sales receipt fixture id to the created receipt (seedSalesReceipts).
export async function seedDeposits(
    pb: PocketBase,
    ctx: SeedContext,
    accountIds: Map<string, string>,
    salesReceiptIds: Map<string, string>
): Promise<void> {
    const today = isoDay(new Date())
    const undeposited = seededAccountId(accountIds, '1200', 'the seeded deposit receipts')
    const firstFixture = SALES_RECEIPT_SEED_IDS[0]
    const firstId = salesReceiptIds.get(firstFixture)
    if (firstId === undefined) {
        throw new Error(`seed: sales receipt ${firstFixture} was not created`)
    }
    const first = await pb
        .collection('books_sales_receipts')
        .getOne<{ customer: string }>(firstId, { fields: 'customer' })
    const productLine = SALES_RECEIPT_LINES.find(
        line =>
            line.sales_receipt === firstFixture &&
            line.kind === 'item' &&
            line.product !== '' &&
            !line.taxable
    )
    if (productLine === undefined) {
        throw new Error(`seed: sales receipt ${firstFixture} has no untaxed product line`)
    }
    const receiptIds = new Map<string, string>()
    for (const receipt of DEPOSIT_SEED.receipts) {
        const created = await pb.collection('books_sales_receipts').create({
            customer: first.customer,
            status: 'draft',
            date: today,
            tax_rate: '',
            payment_method: receipt.payment_method,
            reference_no: '',
            deposit_to: undeposited,
            memo: `Seed deposit receipt ${receipt.key}`,
        })
        await pb.collection('books_sales_receipt_lines').create({
            sales_receipt: created.id,
            position: 0,
            kind: 'item',
            product: productLine.product,
            description: productLine.description,
            quantity: 1,
            rate: receipt.amount,
            percent_ppm: 0,
            taxable: false,
        })
        await postSeedDocument(pb, 'books_sales_receipts', created.id, ctx.user.id)
        receiptIds.set(receipt.key, created.id)
    }
    const heldId = receiptIds.get(DEPOSIT_SEED.deposit.holds)
    if (heldId === undefined) {
        throw new Error(`seed: the deposit holds receipt ${DEPOSIT_SEED.deposit.holds}, not seeded`)
    }
    const held = await pb
        .collection('books_sales_receipts')
        .getOne<{ entry: string }>(heldId, { fields: 'entry' })
    const heldLine = await pb.collection('books_journal_lines').getFirstListItem(
        pb.filter('entry = {:entry} && account = {:account}', {
            entry: held.entry,
            account: undeposited,
        })
    )
    const { deposit: seed } = DEPOSIT_SEED
    await pb.collection('books_deposits').create({
        id: SEED_DEPOSIT_ID,
        status: 'draft',
        date: today,
        deposit_to: seededAccountId(accountIds, seed.depositNumber, 'the seeded deposit'),
        memo: seed.memo,
    })
    await pb
        .collection('books_deposit_items')
        .create({ deposit: SEED_DEPOSIT_ID, line: heldLine.id, position: 0 })
    await pb.collection('books_deposit_lines').create({
        deposit: SEED_DEPOSIT_ID,
        account: seededAccountId(accountIds, seed.line.accountNumber, 'the seeded deposit line'),
        description: seed.line.description,
        amount: seed.line.amount,
        position: 0,
    })
    // A deposit has no revision (postSeedDocument's), so the post is the status update
    // alone; the superuser names the seeded user as the poster.
    await pb
        .collection('books_deposits')
        .update(SEED_DEPOSIT_ID, { status: 'posted', posted_by: ctx.user.id })
}

// The memo of a seeded refund receipt names its role, so a spec finds it.
function seedRefundReceiptMemo(role: 'refund' | 'payout' | 'draft'): string {
    return `Seed refund receipt ${role}`
}

// Creates a fixture refund receipt as a draft with its lines, through the writes the
// refund receipt form makes: the header, then its lines in order. The Refund from account
// is a fixture id, so it resolves by its number; `customerIds` maps a customer-form
// fixture id to the created customer's id. `salesReceipt` and `creditMemo` are the
// created ids of its source ('' for none). The amounts and totals are the server's.
async function createSeedRefundReceipt(
    pb: PocketBase,
    input: {
        fixture: RefundReceiptRecord
        lines: readonly RefundReceiptLineRecord[]
        memo: string
        salesReceipt: string
        creditMemo: string
    },
    accountIds: Map<string, string>,
    customerIds: Map<string, string>
): Promise<string> {
    const { fixture } = input
    const customer = fixture.customer === '' ? '' : customerIds.get(fixture.customer)
    if (customer === undefined) {
        throw new Error(
            `seed: refund receipt ${fixture.id} names customer ${fixture.customer}, which was not created`
        )
    }
    const number = REFUND_FROM_ACCOUNTS.find(row => row.id === fixture.refund_from)?.number
    const refundFrom = number === undefined ? undefined : accountIds.get(number)
    if (refundFrom === undefined) {
        throw new Error(
            `seed: refund receipt ${fixture.id} refunds from ${fixture.refund_from}, which was not created`
        )
    }
    const created = await pb.collection('books_refund_receipts').create({
        customer,
        status: 'draft',
        date: fixture.date,
        tax_rate: fixture.tax_rate,
        payment_method: fixture.payment_method,
        reference_no: fixture.reference_no,
        refund_from: refundFrom,
        sales_receipt: input.salesReceipt,
        credit_memo: input.creditMemo,
        message: fixture.message,
        memo: input.memo,
        bill_to: fixture.bill_to,
        email: fixture.email,
    })
    const ordered = [...input.lines].sort((a, b) => a.position - b.position)
    for (const line of ordered) {
        await pb.collection('books_refund_receipt_lines').create({
            refund_receipt: created.id,
            position: line.position,
            kind: line.kind,
            product: line.product,
            description: line.description,
            quantity: line.quantity,
            rate: line.rate,
            percent_ppm: line.percent_ppm,
            taxable: line.taxable,
        })
    }
    return created.id
}

function refundFixture(id: string): RefundReceiptRecord {
    const row = REFUND_RECEIPTS.find(candidate => candidate.id === id)
    if (row === undefined) throw new Error(`seed: refund receipt ${id} is not in REFUND_RECEIPTS`)
    return row
}

// Spec §4.6, plan decision "Seed pick": posts the refund of the seeded sales receipt 1004
// (2026-11-12, Check from 1000 Business Checking); posts the seed-only credit memo of
// Aspen Ridge Dental (2026-11-16) through the credit memo form's writes, then the payout of
// part of it (2026-11-17, Bank transfer from 1000), so the server writes its credits row
// and lowers the memo's balance; then keeps REFUND_RECEIPT_SEED_DRAFT_ID a draft.
// `salesReceiptIds` maps a fixture sales receipt id to the created receipt's id.
export async function seedRefundReceipts(
    pb: PocketBase,
    ctx: SeedContext,
    accountIds: Map<string, string>,
    customerIds: Map<string, string>,
    salesReceiptIds: Map<string, string>
): Promise<void> {
    const refund = refundFixture(REFUND_RECEIPT_IDS.posted)
    const salesReceipt = salesReceiptIds.get(refund.sales_receipt)
    if (salesReceipt === undefined) {
        throw new Error(
            `seed: refund receipt ${refund.id} names sales receipt ${refund.sales_receipt}, which was not posted`
        )
    }
    const refundId = await createSeedRefundReceipt(
        pb,
        {
            fixture: refund,
            lines: REFUND_RECEIPT_LINES.filter(line => line.refund_receipt === refund.id),
            memo: seedRefundReceiptMemo('refund'),
            salesReceipt,
            creditMemo: '',
        },
        accountIds,
        customerIds
    )
    await postSeedDocument(pb, 'books_refund_receipts', refundId, ctx.user.id)

    const memoId = await createSeedRefundCreditMemo(pb, customerIds)
    await postSeedDocument(pb, 'books_credit_memos', memoId, ctx.user.id)
    const payoutId = await createSeedRefundReceipt(
        pb,
        {
            fixture: REFUND_SEED_PAYOUT,
            lines: REFUND_SEED_PAYOUT_LINES,
            memo: seedRefundReceiptMemo('payout'),
            salesReceipt: '',
            creditMemo: memoId,
        },
        accountIds,
        customerIds
    )
    await postSeedDocument(pb, 'books_refund_receipts', payoutId, ctx.user.id)

    const draft = refundFixture(REFUND_RECEIPT_SEED_DRAFT_ID)
    await createSeedRefundReceipt(
        pb,
        {
            fixture: draft,
            lines: REFUND_RECEIPT_LINES.filter(line => line.refund_receipt === draft.id),
            memo: seedRefundReceiptMemo('draft'),
            salesReceipt: '',
            creditMemo: '',
        },
        accountIds,
        customerIds
    )
}

// The seed-only credit memo the payout names, through the writes the credit memo form
// makes (createSeedCreditMemo's): the header with no invoice, then its lines in order.
async function createSeedRefundCreditMemo(
    pb: PocketBase,
    customerIds: Map<string, string>
): Promise<string> {
    const fixture = REFUND_SEED_CREDIT_MEMO
    const customer = customerIds.get(fixture.customer)
    if (customer === undefined) {
        throw new Error(
            `seed: credit memo ${fixture.id} names customer ${fixture.customer}, which was not created`
        )
    }
    const created = await pb.collection('books_credit_memos').create({
        customer,
        status: 'draft',
        date: fixture.date,
        bill_to: fixture.bill_to,
        email: fixture.email,
        tax_rate: fixture.tax_rate,
        message: fixture.message,
        memo: fixture.memo,
        invoice: '',
    })
    const ordered = [...REFUND_SEED_CREDIT_MEMO_LINES].sort((a, b) => a.position - b.position)
    for (const line of ordered) {
        await pb.collection('books_credit_memo_lines').create({
            credit_memo: created.id,
            position: line.position,
            kind: line.kind,
            product: line.product,
            description: line.description,
            quantity: line.quantity,
            rate: line.rate,
            percent_ppm: line.percent_ppm,
            taxable: line.taxable,
        })
    }
    return created.id
}

// Creates a sales tax liability fixture document as a draft, through the writes the
// invoice and sales receipt forms make. The fixture ids are valid PocketBase ids and
// are sent; the server numbers each document, so the fixture's numbers are not sent.
async function createSalesTaxDocument(
    pb: PocketBase,
    fixture: SalesDocumentFixture,
    accountIds: Map<string, string>,
    customerIds: Map<string, string>
): Promise<void> {
    const customer =
        fixture.customer_fixture_id === '' ? '' : customerIds.get(fixture.customer_fixture_id)
    if (customer === undefined) {
        throw new Error(
            `seed: sales tax document ${fixture.id} names customer ${fixture.customer_fixture_id}, which was not created`
        )
    }
    const header = {
        id: fixture.id,
        customer,
        status: 'draft',
        date: fixture.date,
        tax_rate: fixture.tax_rate,
        memo: salesTaxLiabilitySeedMemo(fixture.id),
    }
    if (fixture.kind === 'invoice') {
        await pb
            .collection('books_invoices')
            .create({ ...header, due_date: fixture.date, terms: 'due_on_receipt' })
    } else {
        const depositTo = accountIds.get('1000')
        if (depositTo === undefined) {
            throw new Error(
                `seed: sales tax receipt ${fixture.id} deposits to 1000, which was not created`
            )
        }
        await pb
            .collection('books_sales_receipts')
            .create({ ...header, deposit_to: depositTo, payment_method: 'cash' })
    }
    // A line's own taxable flag decides its tax, not the product's.
    const nonTaxable = fixture.subtotal - fixture.taxable
    const lines = [
        { rate: fixture.taxable, taxable: true },
        { rate: nonTaxable, taxable: false },
    ].filter(line => line.rate > 0)
    const linesCollection =
        fixture.kind === 'invoice' ? 'books_invoice_lines' : 'books_sales_receipt_lines'
    const parentField = fixture.kind === 'invoice' ? 'invoice' : 'sales_receipt'
    for (const [position, line] of lines.entries()) {
        await pb.collection(linesCollection).create({
            [parentField]: fixture.id,
            position,
            kind: 'item',
            product: 'prodbookkeep001',
            quantity: 1,
            rate: line.rate,
            taxable: line.taxable,
        })
    }
}

// Posts the SALES_TAX_DOCUMENTS fixture documents in order (spec §5: October 2026,
// a group rate over two agencies, a sales receipt with no customer, a 0% rate, a
// document with no taxable line), keeps the draft a draft, and voids
// SALES_TAX_LIABILITY_VOID_TARGET after its post, so a dev book shows a void drop out.
// The void is the update the invoice read view's Void sends: no revision (the server
// refuses a void that sends one). `accountIds` maps a seed account number to the
// created account's id; `customerIds` maps a customer-form fixture id to the created
// customer's id.
export async function seedSalesTaxLiability(
    pb: PocketBase,
    ctx: SeedContext,
    accountIds: Map<string, string>,
    customerIds: Map<string, string>
): Promise<void> {
    for (const fixture of SALES_TAX_DOCUMENTS) {
        await createSalesTaxDocument(pb, fixture, accountIds, customerIds)
        if (fixture.status === 'draft') continue
        const collection = fixture.kind === 'invoice' ? 'books_invoices' : 'books_sales_receipts'
        await postSeedDocument(pb, collection, fixture.id, ctx.user.id)
        if (fixture.id === SALES_TAX_LIABILITY_VOID_TARGET) {
            await pb
                .collection(collection)
                .update(fixture.id, { status: 'void', voided_by: ctx.user.id })
        }
    }
}

// Makes the fixture's inactive tax rows inactive once the documents under them are
// posted: groups, then rates, then agencies, because the rate guard refuses a rate in
// an active group and the agency guard an agency with active rates.
export async function retireSeededTax(pb: PocketBase): Promise<void> {
    for (const row of TAX_GROUPS.filter(g => g.inactive)) {
        await pb.collection('books_tax_rates').update(row.id, { inactive: true })
    }
    for (const row of TAX_RATES.filter(r => r.inactive)) {
        await pb.collection('books_tax_rates').update(row.id, { inactive: true })
    }
    for (const agency of TAX_AGENCIES.filter(a => a.inactive)) {
        await pb.collection('books_tax_agencies').update(agency.id, { inactive: true })
    }
}

// Creates the ESTIMATE_SEED_IDS fixture estimates, in order, through the writes the
// estimate form makes: create the estimate with its status, then its lines. The server
// numbers each at its create (1001 to 1005 on a fresh book; the fixture's numbers are
// the same), computes every amount and the totals, and writes no journal entry. A
// closed estimate is closed only by the first save of an invoice made from it, so the
// closed one is created Accepted and then closed by seedConvertedInvoice. The product
// and tax rate fixture ids are valid PocketBase ids and are sent as-is; `customerIds`
// maps a customer-form fixture id to the created customer's id.
export async function seedEstimates(
    pb: PocketBase,
    customerIds: Map<string, string>
): Promise<void> {
    const createdIds = new Map<string, string>()
    for (const id of ESTIMATE_SEED_IDS) {
        const fixture = ESTIMATES.find(row => row.id === id)
        if (fixture === undefined) throw new Error(`seed: estimate ${id} is not in ESTIMATES`)
        const customer = customerIds.get(fixture.customer)
        if (customer === undefined) {
            throw new Error(
                `seed: estimate ${id} names customer ${fixture.customer}, which was not created`
            )
        }
        const status = fixture.status === 'closed' ? 'accepted' : fixture.status
        const created = await pb.collection('books_estimates').create({
            customer,
            status,
            date: fixture.date,
            expiration_date: fixture.expiration_date,
            accepted_by: fixture.accepted_by,
            accepted_date: fixture.accepted_date,
            tax_rate: fixture.tax_rate,
            message: fixture.message,
            memo: fixture.memo,
            bill_to: fixture.bill_to,
            email: fixture.email,
        })
        for (const line of ESTIMATE_LINES.filter(row => row.estimate === id)) {
            await pb.collection('books_estimate_lines').create({
                estimate: created.id,
                position: line.position,
                kind: line.kind,
                product: line.product,
                description: line.description,
                quantity: line.quantity,
                rate: line.rate,
                percent_ppm: line.percent_ppm,
                taxable: line.taxable,
            })
        }
        createdIds.set(id, created.id)
    }
    await seedConvertedInvoice(pb, customerIds, createdIds)
}

function salesListCustomer(customerIds: Map<string, string>, fixtureId: string, owner: string) {
    if (fixtureId === '') return ''
    const customer = customerIds.get(fixtureId)
    if (customer === undefined) {
        throw new Error(`seed: ${owner} names customer ${fixtureId}, which was not created`)
    }
    return customer
}

// Creates the sales lists' draft documents (SALES_LIST_SEED_DRAFTS) with the create call
// each kind's seed makes for its draft step, and no post: a draft moves no ledger total
// and takes no number. The fixture ids are valid PocketBase ids and are sent as-is;
// `customerIds` maps a customer-form fixture id to the created customer's id. A sales
// receipt needs a deposit account even as a draft, so it takes 1200 Undeposited funds, as
// the seeded receipt drafts do; a draft payment has none and no application row.
export async function seedSalesListDrafts(
    pb: PocketBase,
    accountIds: Map<string, string>,
    customerIds: Map<string, string>
): Promise<void> {
    for (const row of SALES_LIST_SEED_DRAFTS.invoices) {
        await pb.collection('books_invoices').create({
            id: row.id,
            customer: salesListCustomer(customerIds, row.customer, `invoice ${row.id}`),
            status: 'draft',
            date: row.date,
            due_date: row.due_date,
            memo: row.memo,
        })
    }
    const depositTo = seededAccountId(accountIds, '1200', 'the sales list receipt drafts')
    for (const row of SALES_LIST_SEED_DRAFTS.salesReceipts) {
        await pb.collection('books_sales_receipts').create({
            id: row.id,
            customer: salesListCustomer(customerIds, row.customer, `sales receipt ${row.id}`),
            status: 'draft',
            date: row.date,
            deposit_to: depositTo,
            memo: row.memo,
        })
    }
    for (const row of SALES_LIST_SEED_DRAFTS.payments) {
        await pb.collection('books_payments').create({
            id: row.id,
            customer: salesListCustomer(customerIds, row.customer, `payment ${row.id}`),
            status: 'draft',
            date: row.date,
            amount: row.amount,
            memo: row.memo,
        })
    }
    for (const row of SALES_LIST_SEED_DRAFTS.creditMemos) {
        await pb.collection('books_credit_memos').create({
            id: row.id,
            customer: salesListCustomer(customerIds, row.customer, `credit memo ${row.id}`),
            status: 'draft',
            date: row.date,
            memo: row.memo,
        })
    }
}

// Creates party contacts as the contact dialog does, with server-assigned ids (the
// fixture's `id`, `created` and `updated` are not sent). Saving a primary contact clears
// the flag on its party's other contacts, so the primaries are created last and stay
// primary. `partyOf` gives the row's stored party columns, or throws for a party that was
// not created.
async function createPartyContacts(
    pb: PocketBase,
    contacts: readonly BooksPartyContacts[],
    partyOf: (contact: BooksPartyContacts) => Pick<BooksPartyContacts, 'customer' | 'vendor'>
): Promise<void> {
    const primariesLast = [
        ...contacts.filter(c => !c.is_primary),
        ...contacts.filter(c => c.is_primary),
    ]
    for (const contact of primariesLast) {
        const { id: _id, created: _created, updated: _updated, ...row } = contact
        await pb.collection('books_party_contacts').create({ ...row, ...partyOf(contact) })
    }
}

// Creates the customer page's contacts (CUSTOMER_PAGE_CONTACTS). `customerIds` maps a
// customer-form fixture id to the created customer's id.
export async function seedPartyContacts(
    pb: PocketBase,
    customerIds: Map<string, string>
): Promise<void> {
    await createPartyContacts(pb, CUSTOMER_PAGE_CONTACTS, contact => {
        const customer = customerIds.get(contact.customer)
        if (customer === undefined) {
            throw new Error(
                `seed: contact ${contact.id} names customer ${contact.customer}, which was not created`
            )
        }
        return { customer, vendor: contact.vendor }
    })
}

// Creates the vendor page's contacts (VENDOR_PAGE_CONTACTS). seedVendors keeps the
// vendor-form fixture ids, so a contact's vendor id is sent as it is.
export async function seedVendorContacts(pb: PocketBase): Promise<void> {
    const vendorIds = new Set(VENDORS.map(vendor => vendor.id))
    await createPartyContacts(pb, VENDOR_PAGE_CONTACTS, contact => {
        if (!vendorIds.has(contact.vendor)) {
            throw new Error(
                `seed: contact ${contact.name} names vendor ${contact.vendor}, which is not a seeded vendor`
            )
        }
        return { customer: contact.customer, vendor: contact.vendor }
    })
}

// The days a seeded declined estimate stays open before its customer's answer: the
// response guard refuses an answer on an expired estimate, so the expiration date is
// after the seed's today (the fixture's fixed date would make the seed fail later).
const DECLINE_SEED_OPEN_DAYS = 90

// Creates the DECLINE_ESTIMATES (1006 and 1007, right after seedEstimates' five) Pending
// with their lines, then saves each one's DECLINE_RESPONSES row as the superuser, not
// through a public request. The server's response guard runs on that create and sets the
// estimate to Rejected, so the seeded state is the one a real decline makes. The server
// gives each estimate its public token; the fixture's is never sent.
export async function seedDeclinedEstimates(
    pb: PocketBase,
    customerIds: Map<string, string>
): Promise<void> {
    const now = new Date()
    const expirationDate = isoDay(
        new Date(now.getFullYear(), now.getMonth(), now.getDate() + DECLINE_SEED_OPEN_DAYS)
    )
    for (const fixture of DECLINE_ESTIMATES) {
        const customer = customerIds.get(fixture.customer)
        if (customer === undefined) {
            throw new Error(
                `seed: declined estimate ${fixture.id} names customer ${fixture.customer}, which was not created`
            )
        }
        const response = DECLINE_RESPONSES.find(row => row.estimate === fixture.id)
        if (response === undefined) {
            throw new Error(`seed: declined estimate ${fixture.id} has no DECLINE_RESPONSES row`)
        }
        const created = await pb.collection('books_estimates').create({
            customer,
            status: 'pending',
            date: fixture.date,
            expiration_date: expirationDate,
            tax_rate: fixture.tax_rate,
            message: fixture.message,
            memo: fixture.memo,
            bill_to: fixture.bill_to,
            email: fixture.email,
        })
        for (const line of DECLINE_ESTIMATE_LINES.filter(row => row.estimate === fixture.id)) {
            await pb.collection('books_estimate_lines').create({
                estimate: created.id,
                position: line.position,
                kind: line.kind,
                product: line.product,
                description: line.description,
                quantity: line.quantity,
                rate: line.rate,
                percent_ppm: line.percent_ppm,
                taxable: line.taxable,
            })
        }
        await pb.collection('books_estimate_responses').create({
            estimate: created.id,
            decision: response.decision,
            name: response.name,
            reason: response.reason,
        })
    }
}

// Saves CONVERTED_INVOICE as a draft that names its estimate, then its lines, as the
// invoice form made from an estimate does: the server closes the estimate at this first
// save. A draft posts nothing. `estimateIds` maps an estimate fixture id to the created
// estimate's id.
async function seedConvertedInvoice(
    pb: PocketBase,
    customerIds: Map<string, string>,
    estimateIds: Map<string, string>
): Promise<void> {
    const invoice = CONVERTED_INVOICE
    const customer = customerIds.get(invoice.customer)
    const estimate = estimateIds.get(invoice.estimate)
    if (customer === undefined || estimate === undefined) {
        throw new Error(
            `seed: the converted invoice names customer ${invoice.customer} and estimate ${invoice.estimate}; one was not created`
        )
    }
    const created = await pb.collection('books_invoices').create({
        customer,
        status: 'draft',
        date: invoice.date,
        due_date: invoice.due_date,
        terms: invoice.terms,
        tax_rate: invoice.tax_rate,
        message: invoice.message,
        memo: invoice.memo,
        bill_to: invoice.bill_to,
        email: invoice.email,
        estimate,
    })
    for (const line of CONVERTED_INVOICE_LINES) {
        await pb.collection('books_invoice_lines').create({
            invoice: created.id,
            position: line.position,
            kind: line.kind,
            product: line.product,
            description: line.description,
            quantity: line.quantity,
            rate: line.rate,
            percent_ppm: line.percent_ppm,
            taxable: line.taxable,
        })
    }
}

// Saves the BILL_SEED_IDS fixture bills, in order, through the writes the bill form
// makes: create the draft, create its lines, then post it, so the server numbers each
// (1001 void, 1002, 1003 on a fresh book, as the fixture shows), computes every product
// line's amount and the totals, and writes the journal entry; the void one is then
// voided, and the draft stays a draft. An account line's amount is typed, so it is sent;
// a product line's is the server's. A line names its account by seed account number;
// `accountIds` maps it to the created account's id. The vendor and product fixture ids
// are valid PocketBase ids and are sent as-is. Returns the created id of each fixture
// bill, by fixture id.
export async function seedBills(
    pb: PocketBase,
    ctx: SeedContext,
    accountIds: Map<string, string>
): Promise<Map<string, string>> {
    const billIds = new Map<string, string>()
    for (const id of BILL_SEED_IDS) {
        const fixture = BILLS.find(row => row.id === id)
        if (fixture === undefined) throw new Error(`seed: bill ${id} is not in BILLS`)
        const created = await pb.collection('books_bills').create({
            vendor: fixture.vendor,
            status: 'draft',
            date: fixture.date,
            due_date: fixture.due_date,
            terms: fixture.terms,
            ref_no: fixture.ref_no,
            memo: fixture.memo,
            mailing_address: fixture.mailing_address,
        })
        billIds.set(id, created.id)
        for (const line of BILL_LINES.filter(row => row.bill === id)) {
            const account = seededAccountId(accountIds, line.account_number, `bill line ${line.id}`)
            const typed =
                line.kind === 'account'
                    ? { account, amount: line.amount }
                    : { product: line.product, quantity: line.quantity, rate: line.rate }
            await pb.collection('books_bill_lines').create({
                bill: created.id,
                position: line.position,
                kind: line.kind,
                description: line.description,
                ...typed,
            })
        }
        if (fixture.status === 'draft') continue
        await postSeedDocument(pb, 'books_bills', created.id, ctx.user.id)
        if (fixture.status === 'void') {
            await pb
                .collection('books_bills')
                .update(created.id, { status: 'void', voided_by: ctx.user.id })
        }
    }
    for (const fixture of PAY_BILLS_SEED_BILLS) {
        const vendor = VENDORS.find(row => row.id === fixture.vendor)
        if (vendor === undefined) {
            throw new Error(
                `seed: bill ${fixture.key} names vendor ${fixture.vendor}, not in VENDORS`
            )
        }
        const created = await pb.collection('books_bills').create({
            vendor: fixture.vendor,
            status: 'draft',
            date: fixture.date,
            due_date: fixture.due_date,
            terms: vendor.terms,
            ref_no: fixture.ref_no,
            memo: fixture.memo,
            mailing_address: vendor.address,
        })
        await pb.collection('books_bill_lines').create({
            bill: created.id,
            position: 0,
            kind: 'account',
            description: '',
            account: seededAccountId(accountIds, fixture.accountNumber, `bill ${fixture.key}`),
            amount: fixture.amount,
        })
        await postSeedDocument(pb, 'books_bills', created.id, ctx.user.id)
    }
    return billIds
}

// The five fixture orders, as the order form saves them (purchase order spec §4 seed): the
// header first, then each line, in fixture order, so the server numbers them 1001 to 1005.
// Every order is created open and no bill names one yet, so the fixture's closed orders and
// received values are the reference's, not the seed's. The server sets the number, the
// sequence, the totals and every open value, and the line saves put the Inventory item's
// two on order ("on PO"). A superuser create keeps `created_by` (server/fields.go
// stampActor), so the seeded user is named, as seedBills names it.
export async function seedPurchaseOrders(
    pb: PocketBase,
    ctx: SeedContext,
    accountIds: Map<string, string>
): Promise<void> {
    for (const order of PURCHASE_ORDERS) {
        const created = await pb.collection('books_purchase_orders').create({
            id: order.id,
            vendor: order.vendor,
            status: 'open',
            date: order.date,
            mailing_address: order.mailing_address,
            email: order.email,
            ship_to: order.ship_to,
            message: order.message,
            memo: order.memo,
            created_by: ctx.user.id,
        })
        for (const line of PURCHASE_ORDER_LINES.filter(row => row.purchase_order === order.id)) {
            const account = seededAccountId(
                accountIds,
                line.account_number,
                `purchase order line ${line.id}`
            )
            const typed =
                line.kind === 'account'
                    ? { account, amount: line.amount }
                    : { product: line.product, quantity: line.quantity, rate: line.rate }
            await pb.collection('books_purchase_order_lines').create({
                id: line.id,
                purchase_order: created.id,
                position: line.position,
                kind: line.kind,
                description: line.description,
                ...typed,
            })
        }
    }
}

// The bills of PURCHASE_ORDER_BILLS (purchase order spec §4 seed, §3.8), saved as Copy to
// bill saves one: a draft that names its order, with the order's vendor, mailing address
// and the vendor's terms, then a line for each fixture line that names its order line
// (`po_line`) with the order line's product and rate and the bill's quantity, or its
// account and the bill's amount. The posted ones are posted (postSeedDocument), so the
// server writes each order's received, billed and open values and closes 1001 as
// received. 1002 is then closed by hand, as an admin's Close does it: after its bill
// posts, with the revision the seed reads just before (as postSeedDocument does). A
// superuser write keeps the body's `closed_by` (server/fields.go stampActor).
export async function seedPurchaseOrderBills(
    pb: PocketBase,
    ctx: SeedContext,
    accountIds: Map<string, string>
): Promise<void> {
    for (const bill of PURCHASE_ORDER_BILLS) {
        const order = PURCHASE_ORDERS.find(row => row.id === bill.purchase_order)
        if (order === undefined) {
            throw new Error(
                `seed: bill ${bill.id} names order ${bill.purchase_order}, not in PURCHASE_ORDERS`
            )
        }
        const vendor = VENDORS.find(row => row.id === order.vendor)
        if (vendor === undefined) {
            throw new Error(`seed: order ${order.id} names vendor ${order.vendor}, not in VENDORS`)
        }
        const created = await pb.collection('books_bills').create({
            vendor: order.vendor,
            status: 'draft',
            date: bill.date,
            due_date: dueDateFor(bill.date, vendor.terms) ?? bill.date,
            terms: vendor.terms,
            mailing_address: order.mailing_address,
            purchase_order: order.id,
        })
        const positions = { item: 0, account: 0 }
        for (const line of bill.lines) {
            const orderLine = PURCHASE_ORDER_LINES.find(row => row.id === line.po_line)
            if (orderLine === undefined) {
                throw new Error(
                    `seed: bill ${bill.id} names order line ${line.po_line}, not in PURCHASE_ORDER_LINES`
                )
            }
            const typed =
                orderLine.kind === 'account'
                    ? {
                          account: seededAccountId(
                              accountIds,
                              orderLine.account_number,
                              `bill ${bill.id} line ${line.po_line}`
                          ),
                          amount: line.amount,
                      }
                    : { product: orderLine.product, quantity: line.quantity, rate: orderLine.rate }
            await pb.collection('books_bill_lines').create({
                bill: created.id,
                position: positions[orderLine.kind],
                kind: orderLine.kind,
                description: orderLine.description,
                po_line: line.po_line,
                ...typed,
            })
            positions[orderLine.kind] += 1
        }
        if (bill.status === 'posted') {
            await postSeedDocument(pb, 'books_bills', created.id, ctx.user.id)
        }
    }
    const orders = pb.collection('books_purchase_orders')
    const { revision } = await orders.getOne<{ revision: number }>(
        PURCHASE_ORDER_IDS.closedManual,
        {
            fields: 'revision',
        }
    )
    await orders.update(PURCHASE_ORDER_IDS.closedManual, {
        status: 'closed',
        closed_by: ctx.user.id,
        revision: revision + 1,
    })
}

// The bins, the four Inventory items, the scanner's bills, three inventory adjustments and
// the newest move between bins (inventory-adjust spec §4 Seed), then the inventory-reports
// rows (its spec §4 Seed: the bins A-2 and A-10, the printer's default bin, the bubble
// mailers and their move between bins), in the order the server needs. Every bin is
// created active, because the line and item guards refuse an inactive bin; Back room is
// made inactive last, with the scanner's increase still in it. Each item
// is created as seedProducts creates a product, with its default bin and opening stock, so
// the server posts its opening adjustment in that bin. The replaced adjustment posts
// before the one that names it in `replaces`, whose post voids it. The seed is a
// superuser, so stampActor stamps nothing: each post names the seed user in `posted_by`
// (the replaced adjustment is voided as that poster) and the transfer in `created_by`.
// The seed reads no number: screens and tests find the rows by memo.
export async function seedInventory(
    pb: PocketBase,
    ctx: SeedContext,
    accountIds: Map<string, string>
): Promise<void> {
    const binIds = new Map<string, string>()
    for (const bin of [...BINS, ...REPORT_BINS_ADDED]) {
        const created = await pb
            .collection('books_bins')
            .create({ id: bin.id, name: bin.name, note: bin.note, inactive: false })
        binIds.set(bin.id, created.id)
    }
    const binOf = (id: string) => {
        if (id === NO_BIN) return NO_BIN
        const created = binIds.get(id)
        if (created === undefined) throw new Error(`seed: bin ${id} is not in REPORT_BINS`)
        return created
    }
    // seedProducts made the label printer before any bin existed (inventory-reports
    // spec §4 Seed): it gets its default bin here, so Stock Status lists it at 0 there.
    await pb
        .collection('books_products')
        .update(INVENTORY_PRINTER.id, { default_bin: binOf(SEED_PRINTER_DEFAULT_BIN) })

    // Each item is created as seedProducts creates a product, with its default bin and
    // opening stock, so the server posts its opening adjustment in that bin.
    const createItem = async (item: InventoryItemRecord & { preferred_vendor?: string }) => {
        const {
            quantity_on_hand: _onHand,
            stock_value: _value,
            quantity_on_po: _onPo,
            low_stock: _low,
            currency: _currency,
            inactive: _inactive,
            default_bin,
            ...row
        } = item
        const income_account = seededAccountId(accountIds, '4000', `product ${item.id}`)
        const created = await pb.collection('books_products').create({
            ...row,
            default_bin: binOf(default_bin),
            income_account,
            expense_account: '',
            inactive: false,
        })
        return created.id
    }
    const itemIds = new Map<string, string>()
    for (const item of INVENTORY_ITEMS) {
        itemIds.set(item.id, await createItem(item))
    }
    const itemOf = (id: string) => {
        const created = itemIds.get(id)
        if (created === undefined) throw new Error(`seed: item ${id} is not in INVENTORY_ITEMS`)
        return created
    }

    for (const receipt of SEED_RECEIPTS) {
        const vendor = VENDORS.find(row => row.id === receipt.vendor)
        if (vendor === undefined) {
            throw new Error(
                `seed: bill ${receipt.id} names vendor ${receipt.vendor}, not in VENDORS`
            )
        }
        const created = await pb.collection('books_bills').create({
            id: receipt.id,
            vendor: receipt.vendor,
            status: 'draft',
            date: receipt.date,
            due_date: dueDateFor(receipt.date, vendor.terms) ?? receipt.date,
            terms: vendor.terms,
            memo: receipt.memo,
            mailing_address: vendor.address,
        })
        await pb.collection('books_bill_lines').create({
            bill: created.id,
            position: 0,
            kind: 'item',
            description: inventoryItem(receipt.product).purchase_description,
            product: itemOf(receipt.product),
            quantity: receipt.quantity,
            rate: receipt.rate,
        })
        await postSeedDocument(pb, 'books_bills', created.id, ctx.user.id)
    }

    const adjustments = pb.collection('books_inventory_adjustments')
    const createAdjustment = async (id: string, replaces: string) => {
        const fixture = adjustmentOf(id)
        const created = await adjustments.create({
            id: fixture.id,
            kind: 'manual',
            status: 'draft',
            date: fixture.date,
            memo: fixture.memo,
            replaces,
        })
        for (const line of adjustmentLinesOf(id)) {
            await pb.collection('books_inventory_adjustment_lines').create({
                id: line.id,
                adjustment: created.id,
                product: itemOf(line.product),
                position: line.position,
                quantity: line.quantity,
                value: line.value,
                value_given: line.value_given,
                bin: binOf(line.bin),
            })
        }
        return created.id
    }
    const postAdjustment = (id: string) =>
        adjustments.update(id, { status: 'posted', posted_by: ctx.user.id })
    const replacedId = await createAdjustment(SEED_ADJUSTMENT_IDS.replaced, '')
    await postAdjustment(replacedId)
    const postedId = await createAdjustment(SEED_ADJUSTMENT_IDS.posted, replacedId)
    await postAdjustment(postedId)
    await createAdjustment(SEED_ADJUSTMENT_IDS.draft, '')

    const newest = [...BIN_TRANSFERS].sort((a, b) => b.created.localeCompare(a.created))[0]
    if (newest === undefined) throw new Error('seed: BIN_TRANSFERS holds no move between bins')
    await pb.collection('books_bin_transfers').create({
        id: newest.id,
        product: itemOf(newest.product),
        from_bin: binOf(newest.from_bin),
        to_bin: binOf(newest.to_bin),
        quantity: newest.quantity,
        memo: newest.memo,
        created_by: ctx.user.id,
    })

    // The low bubble mailers (inventory-reports spec §4 Seed), after every older seeded
    // document, so their opening adjustment takes the next number (IA-6) and no earlier
    // number moves. Their opening stock lands in A-10; the move of 3 to A-2 puts them in
    // two bins.
    const mailersId = await createItem(BUBBLE_MAILERS)
    await pb.collection('books_bin_transfers').create({
        product: mailersId,
        from_bin: binOf(SEED_MAILERS_TRANSFER.from_bin),
        to_bin: binOf(SEED_MAILERS_TRANSFER.to_bin),
        quantity: SEED_MAILERS_TRANSFER.quantity,
        memo: SEED_MAILERS_TRANSFER.memo,
        created_by: ctx.user.id,
    })

    await pb.collection('books_bins').update(binOf(BIN_IDS.backRoom), { inactive: true })
}

// Pays the bills PAY_BILLS_SEED_BILLS posted, per BILL_PAYMENT_SEED, through the write Pay
// Bills makes: ONE batch holds the payment create (status posted) and its line, and the
// server posts the payment from the create's request hook. The bill is found by the memo
// seedBills gave it, and Paid from by its seed account number. The payment id is set here
// because its line, in the same batch, must name it. The `void` row is then voided by a
// superuser write, which keeps the body's voided_by.
export async function seedBillPayments(
    pb: PocketBase,
    ctx: SeedContext,
    accountIds: Map<string, string>
): Promise<void> {
    for (const row of BILL_PAYMENT_SEED) {
        const bill = await pb
            .collection('books_bills')
            .getFirstListItem<{ id: string; vendor: string }>(
                pb.filter('memo = {:memo} && status = "posted"', { memo: row.billMemo }),
                { fields: 'id,vendor' }
            )
        // A PocketBase id is exactly 15 characters: 'bpseedpartial00', 'bpseedvoid00000'.
        const id = `bpseed${row.key}`.padEnd(15, '0')
        const batch = pb.createBatch()
        batch.collection('books_bill_payments').create({
            id,
            vendor: bill.vendor,
            paid_from: seededAccountId(accountIds, row.paidFromNumber, `bill payment ${row.key}`),
            payment_method: row.payment_method,
            reference_no: row.reference_no,
            status: 'posted',
            date: row.date,
            posted_by: ctx.user.id,
        })
        batch.collection('books_bill_payment_lines').create({
            payment: id,
            bill: bill.id,
            amount: row.amount,
            position: 0,
        })
        await batch.send()
        if (row.key === 'void') {
            await pb
                .collection('books_bill_payments')
                .update(id, { status: 'void', voided_by: ctx.user.id })
        }
    }
}

// Saves the EXPENSE_SEED_IDS fixture expenses, in order, through the writes the expense
// form makes, as seedBills does: create the draft, create its lines, then post it, so the
// server numbers each (1001 void, 1002, 1003 on a fresh book, as the fixture shows),
// computes every product line's amount and the totals, and writes the journal entry; the
// void one is then voided, and the draft stays a draft. Paid from and each account line
// name their account by seed account number; `accountIds` maps it to the created
// account's id. Returns the created id of each fixture expense, by fixture id.
export async function seedExpenses(
    pb: PocketBase,
    ctx: SeedContext,
    accountIds: Map<string, string>
): Promise<Map<string, string>> {
    const expenseIds = new Map<string, string>()
    for (const id of EXPENSE_SEED_IDS) {
        const fixture = EXPENSES.find(row => row.id === id)
        if (fixture === undefined) throw new Error(`seed: expense ${id} is not in EXPENSES`)
        const created = await pb.collection('books_expenses').create({
            vendor: fixture.vendor,
            status: 'draft',
            date: fixture.date,
            paid_from: seededAccountId(accountIds, fixture.paid_from_number, `expense ${id}`),
            payment_method: fixture.payment_method,
            reference_no: fixture.reference_no,
            memo: fixture.memo,
        })
        expenseIds.set(id, created.id)
        for (const line of EXPENSE_LINES.filter(row => row.expense === id)) {
            const account = seededAccountId(
                accountIds,
                line.account_number,
                `expense line ${line.id}`
            )
            const typed =
                line.kind === 'account'
                    ? { account, amount: line.amount }
                    : { product: line.product, quantity: line.quantity, rate: line.rate }
            await pb.collection('books_expense_lines').create({
                expense: created.id,
                position: line.position,
                kind: line.kind,
                description: line.description,
                ...typed,
            })
        }
        if (fixture.status === 'draft') continue
        await postSeedDocument(pb, 'books_expenses', created.id, ctx.user.id)
        if (fixture.status === 'void') {
            await pb
                .collection('books_expenses')
                .update(created.id, { status: 'void', voided_by: ctx.user.id })
        }
    }
    return expenseIds
}

// Saves the VENDOR_CREDIT_SEED_IDS fixture credits, in order, through the writes the vendor
// credit form makes, as seedBills does: create the draft, create its lines, then post it, so
// the server numbers each (1001 unapplied, 1002 partly, 1003 void on a fresh book, as the
// fixture shows), computes every product line's amount, the totals and the balance, and
// writes the journal entry; the void one is then voided, and the draft stays a draft. No
// application is written here. An account line names its account by seed account number;
// `accountIds` maps it to the created account's id. Returns the created id of each fixture
// credit, by fixture id.
export async function seedVendorCredits(
    pb: PocketBase,
    ctx: SeedContext,
    accountIds: Map<string, string>
): Promise<Map<string, string>> {
    const creditIds = new Map<string, string>()
    for (const id of VENDOR_CREDIT_SEED_IDS) {
        const fixture = VENDOR_CREDITS.find(row => row.id === id)
        if (fixture === undefined)
            throw new Error(`seed: vendor credit ${id} is not in VENDOR_CREDITS`)
        const created = await pb.collection('books_vendor_credits').create({
            vendor: fixture.vendor,
            status: 'draft',
            date: fixture.date,
            ref_no: fixture.ref_no,
            memo: fixture.memo,
        })
        creditIds.set(id, created.id)
        for (const line of VENDOR_CREDIT_LINES.filter(row => row.vendor_credit === id)) {
            const account = seededAccountId(
                accountIds,
                line.account_number,
                `vendor credit line ${line.id}`
            )
            const typed =
                line.kind === 'account'
                    ? { account, amount: line.amount }
                    : { product: line.product, quantity: line.quantity, rate: line.rate }
            await pb.collection('books_vendor_credit_lines').create({
                vendor_credit: created.id,
                position: line.position,
                kind: line.kind,
                description: line.description,
                ...typed,
            })
        }
        if (fixture.status === 'draft') continue
        await postSeedDocument(pb, 'books_vendor_credits', created.id, ctx.user.id)
        if (fixture.status === 'void') {
            await pb
                .collection('books_vendor_credits')
                .update(created.id, { status: 'void', voided_by: ctx.user.id })
        }
    }
    return creditIds
}

// Posts VENDOR_CREDIT_SEED_BILL through the writes seedBills makes (one account line), then
// applies the partly applied credit to it with the VENDOR_CREDIT_SEED_APPLICATION_IDS rows,
// through the REST create the apply dialog makes, so the server checks each application and
// lowers the credit's and the bill's balance. The bill is of a vendor with no other open
// bill and the application covers it in full, so it reads Paid and no Pay Bills row
// changes. `creditIds` maps a fixture credit id to the created one. The fixture's appliers
// are reference users the seed does not create: the superuser names the seeded user, and
// the request hook keeps the applier a superuser sends.
export async function seedVendorCreditApplications(
    pb: PocketBase,
    ctx: SeedContext,
    accountIds: Map<string, string>,
    creditIds: Map<string, string>
): Promise<void> {
    const vendor = VENDORS.find(row => row.id === VENDOR_CREDIT_SEED_BILL.vendor)
    if (vendor === undefined) {
        throw new Error(
            `seed: bill ${VENDOR_CREDIT_SEED_BILL.id} names vendor ${VENDOR_CREDIT_SEED_BILL.vendor}, not in VENDORS`
        )
    }
    const bill = await pb.collection('books_bills').create({
        vendor: VENDOR_CREDIT_SEED_BILL.vendor,
        status: 'draft',
        date: VENDOR_CREDIT_SEED_BILL.date,
        due_date: VENDOR_CREDIT_SEED_BILL.due_date,
        terms: vendor.terms,
        ref_no: VENDOR_CREDIT_SEED_BILL.ref_no,
        memo: VENDOR_CREDIT_SEED_BILL.memo,
        mailing_address: vendor.address,
    })
    await pb.collection('books_bill_lines').create({
        bill: bill.id,
        position: 0,
        kind: 'account',
        description: VENDOR_CREDIT_SEED_BILL.description,
        account: seededAccountId(
            accountIds,
            VENDOR_CREDIT_SEED_BILL.account_number,
            `bill ${VENDOR_CREDIT_SEED_BILL.id}`
        ),
        amount: VENDOR_CREDIT_SEED_BILL.total,
    })
    await postSeedDocument(pb, 'books_bills', bill.id, ctx.user.id)
    const billIds = new Map<string, string>([[VENDOR_CREDIT_SEED_BILL.id, bill.id]])
    for (const id of VENDOR_CREDIT_SEED_APPLICATION_IDS) {
        const fixture = VENDOR_CREDIT_APPLICATIONS.find(row => row.id === id)
        if (fixture === undefined) {
            throw new Error(`seed: application ${id} is not in VENDOR_CREDIT_APPLICATIONS`)
        }
        const credit = creditIds.get(fixture.vendor_credit)
        const appliedTo = billIds.get(fixture.bill)
        if (credit === undefined || appliedTo === undefined) {
            throw new Error(
                `seed: application ${id} names a credit or a bill the seed did not post`
            )
        }
        await pb.collection('books_vendor_credit_applications').create({
            id,
            vendor_credit: credit,
            bill: appliedTo,
            amount: fixture.amount,
            date: fixture.date,
            applied_by: ctx.user.id,
        })
    }
}

// Posts the one vendor credit of VENDOR_REFUND_SEED_CREDIT_IDS (Cascade Fuel & Fleet: no
// other seeded credit and no open bill) through the writes seedVendorCredits makes (draft,
// its one account line, then posted), then writes VENDOR_REFUND_SEED_IDS in that order as
// seedPayments writes a payment: the draft, its lines on the created credit, then the post
// with the seeded user as poster. The server numbers the posted ones (1001, 1002 on a fresh
// book), writes their entries and lowers the credit's balance; the void one is then voided,
// which gives its amount back, and the draft stays a draft. The credit ends with 275.00
// unapplied. A refund's Refunded to resolves by the fixture account's number in
// `accountIds`.
export async function seedVendorRefunds(
    pb: PocketBase,
    ctx: SeedContext,
    accountIds: Map<string, string>
): Promise<void> {
    const creditIds = new Map<string, string>()
    for (const id of VENDOR_REFUND_SEED_CREDIT_IDS) {
        const fixture = refundCreditById(id)
        if (fixture === undefined)
            throw new Error(`seed: vendor credit ${id} is not in the fixture`)
        const created = await pb.collection('books_vendor_credits').create({
            vendor: fixture.vendor,
            status: 'draft',
            date: fixture.date,
            ref_no: fixture.ref_no,
            memo: fixture.memo,
        })
        creditIds.set(id, created.id)
        const line = VENDOR_REFUND_SEED_CREDIT_LINE
        await pb.collection('books_vendor_credit_lines').create({
            vendor_credit: created.id,
            position: 0,
            kind: 'account',
            description: line.description,
            account: seededAccountId(accountIds, line.account_number, `vendor credit ${id}`),
            amount: line.amount,
        })
        await postSeedDocument(pb, 'books_vendor_credits', created.id, ctx.user.id)
    }
    for (const id of VENDOR_REFUND_SEED_IDS) {
        const fixture = VENDOR_REFUNDS.find(row => row.id === id)
        if (fixture === undefined)
            throw new Error(`seed: vendor refund ${id} is not in VENDOR_REFUNDS`)
        const accountNumber = REFUND_ACCOUNTS.find(row => row.id === fixture.refunded_to)?.number
        const refundedTo = seededAccountId(accountIds, accountNumber ?? '', `vendor refund ${id}`)
        const created = await pb.collection('books_vendor_refunds').create({
            vendor: fixture.vendor,
            status: 'draft',
            date: fixture.date,
            payment_method: fixture.payment_method,
            reference_no: fixture.reference_no,
            refunded_to: refundedTo,
            amount: fixture.amount,
            memo: fixture.memo,
        })
        for (const line of linesOfRefund(id)) {
            const credit = creditIds.get(line.vendor_credit)
            if (credit === undefined) {
                throw new Error(`seed: vendor refund ${id} names a credit the seed did not post`)
            }
            await pb.collection('books_vendor_refund_lines').create({
                refund: created.id,
                vendor_credit: credit,
                amount: line.amount,
                position: line.position,
            })
        }
        if (fixture.status === 'draft') continue
        await pb
            .collection('books_vendor_refunds')
            .update(created.id, { status: 'posted', posted_by: ctx.user.id })
        if (fixture.status === 'void') {
            await pb
                .collection('books_vendor_refunds')
                .update(created.id, { status: 'void', voided_by: ctx.user.id })
        }
    }
}

// A purchase list line as the bill, expense and vendor credit seeds create it: an account
// line names its account by seed account number and gives its amount; a product line names
// its product, quantity and rate, and the server computes its amount.
function purchaseListLine(
    accountIds: Map<string, string>,
    line: Omit<(typeof PURCHASE_LIST_SEED.billLines)[number], 'bill'>
) {
    if (line.kind === 'account') {
        const account = seededAccountId(accountIds, line.account_number, `line ${line.id}`)
        return { account, amount: line.amount }
    }
    return { product: line.product, quantity: line.quantity, rate: line.rate }
}

// Creates the purchase lists' rows (PURCHASE_LIST_SEED, checkpoint 1 "Seed decision") as
// seedSalesListDrafts creates the sales lists' drafts: each document as a draft with its
// fixture id and the create call its kind's seed makes for the draft step (a field the
// fixture row does not have is sent empty, except a bill's mailing address, which is left
// out: the server takes only null or a full address object, never an empty string),
// then its lines; the draft vendor refund has its header only. Then the posted rows (two
// bills and one vendor credit) are posted with no payment and no application, so as seeded
// bill 1054 reads Overdue and the credit Unapplied. No expense, bill payment or vendor
// refund is posted: they move a bank account's register. An expense draft still needs
// Paid from and a payment method, and a vendor refund draft Refunded to (required
// columns), so they take 1000 Business Checking and cash.
export async function seedPurchaseListRows(
    pb: PocketBase,
    accountIds: Map<string, string>,
    userId: string
): Promise<void> {
    const checking = seededAccountId(accountIds, '1000', 'the purchase list drafts')
    for (const row of PURCHASE_LIST_SEED.bills) {
        await pb.collection('books_bills').create({
            id: row.id,
            vendor: row.vendor,
            status: 'draft',
            date: row.date,
            due_date: row.due_date,
            terms: '',
            ref_no: row.ref_no,
            memo: row.memo,
        })
        for (const line of PURCHASE_LIST_SEED.billLines.filter(l => l.bill === row.id)) {
            await pb.collection('books_bill_lines').create({
                bill: row.id,
                position: line.position,
                kind: line.kind,
                description: line.description,
                ...purchaseListLine(accountIds, line),
            })
        }
        if (row.status === 'posted') await postSeedDocument(pb, 'books_bills', row.id, userId)
    }
    for (const row of PURCHASE_LIST_SEED.expenses) {
        await pb.collection('books_expenses').create({
            id: row.id,
            vendor: row.vendor,
            status: 'draft',
            date: row.date,
            paid_from: checking,
            payment_method: 'cash',
            reference_no: row.reference_no,
            memo: row.memo,
        })
        for (const line of PURCHASE_LIST_SEED.expenseLines.filter(l => l.expense === row.id)) {
            await pb.collection('books_expense_lines').create({
                expense: row.id,
                position: line.position,
                kind: line.kind,
                description: line.description,
                ...purchaseListLine(accountIds, line),
            })
        }
    }
    for (const row of PURCHASE_LIST_SEED.vendorCredits) {
        await pb.collection('books_vendor_credits').create({
            id: row.id,
            vendor: row.vendor,
            status: 'draft',
            date: row.date,
            ref_no: row.ref_no,
            memo: row.memo,
        })
        const lines = PURCHASE_LIST_SEED.vendorCreditLines.filter(l => l.vendor_credit === row.id)
        for (const line of lines) {
            await pb.collection('books_vendor_credit_lines').create({
                vendor_credit: row.id,
                position: line.position,
                kind: line.kind,
                description: line.description,
                ...purchaseListLine(accountIds, line),
            })
        }
        if (row.status === 'posted') {
            await postSeedDocument(pb, 'books_vendor_credits', row.id, userId)
        }
    }
    for (const row of PURCHASE_LIST_SEED.vendorRefunds) {
        await pb.collection('books_vendor_refunds').create({
            id: row.id,
            vendor: row.vendor,
            status: 'draft',
            date: row.date,
            payment_method: '',
            reference_no: row.reference_no,
            refunded_to: checking,
            amount: row.amount,
            memo: row.memo,
        })
    }
}

// The seeded bytes of one attachment, decoded with atob so the seed runs in plain node and
// in the app alike.
function seedFileBytes(id: (typeof SEED_ATTACHMENT_IDS)[number]) {
    return Uint8Array.from(atob(ATTACHMENT_SEED_FILES[id]), c => c.charCodeAt(0))
}

// Uploads the SEED_ATTACHMENT_IDS files, in order, through the REST create, so the server's
// upload hook checks and stamps each file the way an upload from the app is checked. The
// fixture's uploaders are invoice users the seed does not create: the superuser names the
// seeded user, and the hook keeps the uploader a superuser sends. `billIds` and `expenseIds`
// map a fixture document id to the created one.
export async function seedAttachments(
    pb: PocketBase,
    ctx: SeedContext,
    billIds: Map<string, string>,
    expenseIds: Map<string, string>
): Promise<void> {
    for (const id of SEED_ATTACHMENT_IDS) {
        const fixture = ATTACHMENTS.find(row => row.id === id)
        if (fixture === undefined) throw new Error(`seed: attachment ${id} is not in ATTACHMENTS`)
        const column = fixture.bill !== '' ? 'bill' : 'expense'
        const documentId =
            column === 'bill' ? billIds.get(fixture.bill) : expenseIds.get(fixture.expense)
        if (documentId === undefined) {
            throw new Error(`seed: attachment ${id} names a document the seed did not create`)
        }
        await pb.collection('books_attachments').create({
            [column]: documentId,
            field: fixture.field,
            uploaded_by: ctx.user.id,
            file: new File([seedFileBytes(id)], fixture.name, { type: fixture.mime_type }),
        })
    }
}

interface PostInput {
    date: string
    memo: string
    lines: SeedLine[]
    replaces?: string
}

async function postEntry(
    pb: PocketBase,
    ctx: SeedContext,
    ids: Map<string, string>,
    input: PostInput
): Promise<string> {
    const created = await pb.collection('books_journal_entries').create({
        date: input.date,
        memo: input.memo,
        status: 'draft',
        doc_type: 'journal',
        origin: 'manual',
        created_by: ctx.user.id,
        ...(input.replaces ? { replaces: input.replaces } : {}),
    })
    for (const [position, [key, debit, credit]] of input.lines.entries()) {
        await pb.collection('books_journal_lines').create({
            entry: created.id,
            account: ids.get(key),
            debit,
            credit,
            position,
        })
    }
    await postSeedDraft(pb, created.id, ctx.user.id)
    return created.id
}

// Dated relative to today so the register has rows in This month and This fiscal year on any date.
async function seedRegisterEntries(pb: PocketBase, ctx: SeedContext, ids: Map<string, string>) {
    const now = new Date()
    const today = isoDay(now)
    const settings = (await pb.collection('books_settings').getFullList({ perPage: 1 }))[0]
    const fiscalStart = fiscalYearStart(now, settings?.fiscal_year_start_month ?? 1)
    // A second day in This month, so the register's date order compares two days. On the 1st
    // the month has no earlier day.
    const monthStart = isoDay(new Date(now.getFullYear(), now.getMonth(), 1))
    if (monthStart !== today) {
        await postEntry(pb, ctx, ids, {
            date: monthStart,
            memo: 'Register month start',
            lines: [
                ['checking', 2000, 0],
                ['equity', 0, 2000],
            ],
        })
    }
    await postEntry(pb, ctx, ids, {
        date: today,
        memo: 'Register sale',
        lines: [
            ['checking', 125000, 0],
            ['receivable', 0, 125000],
        ],
    })
    await postEntry(pb, ctx, ids, {
        date: today,
        memo: 'Register split payment',
        lines: [
            ['checking', 0, 30000],
            ['rent', 20000, 0],
            ['software', 10000, 0],
        ],
    })
    await postEntry(pb, ctx, ids, {
        date: fiscalStart,
        memo: 'Register fiscal year start',
        lines: [
            ['checking', 50000, 0],
            ['equity', 0, 50000],
        ],
    })
    // Dated today, not at the fiscal start: e2e specs change the fiscal start month on the
    // shared DB, and today is inside This fiscal year for any start month.
    await postEntry(pb, ctx, ids, {
        date: today,
        memo: 'Register long memo '.repeat(12).trim(),
        lines: [
            ['checking', 100, 0],
            ['equity', 0, 100],
        ],
    })
    const original = await postEntry(pb, ctx, ids, {
        date: today,
        memo: 'Register void original',
        lines: [
            ['checking', 40000, 0],
            ['receivable', 0, 40000],
        ],
    })
    await postEntry(pb, ctx, ids, {
        date: today,
        memo: 'Register corrected',
        replaces: original,
        lines: [
            ['checking', 45000, 0],
            ['receivable', 0, 45000],
        ],
    })
}

// One entry per lifecycle state, dated today so the list's fiscal-year range shows them on any date.
async function seedJournalEntries(pb: PocketBase, ctx: SeedContext, ids: Map<string, string>) {
    const now = new Date()
    const today = isoDay(now)
    const nextMonth = isoDay(new Date(now.getFullYear(), now.getMonth() + 1, 1))
    for (const seedEntry of JOURNAL_SEED) {
        const created = await pb.collection('books_journal_entries').create({
            date: today,
            memo: seedEntry.memo,
            status: 'draft',
            doc_type: 'journal',
            origin: 'manual',
            created_by: ctx.user.id,
            ...(seedEntry.autoReverse ? { auto_reverse_on: nextMonth } : {}),
        })
        for (const [position, [key, debit, credit]] of seedEntry.lines.entries()) {
            await pb.collection('books_journal_lines').create({
                entry: created.id,
                account: ids.get(key),
                debit,
                credit,
                position,
            })
        }
        if (seedEntry.state === 'draft') continue
        await postSeedDraft(pb, created.id, ctx.user.id)
        if (seedEntry.state === 'reversed') {
            // The server writes the mirrored lines when the reversal posts.
            const reversal = await pb.collection('books_journal_entries').create({
                date: today,
                memo: `Reversal of ${seedEntry.memo}`,
                status: 'draft',
                doc_type: 'journal',
                origin: 'reversal',
                reverses: created.id,
                created_by: ctx.user.id,
            })
            await postSeedDraft(pb, reversal.id, ctx.user.id)
        }
        if (seedEntry.state === 'voided') {
            await pb.collection('books_journal_entries').update(created.id, { status: 'void' })
        }
    }
}

// Entries whose lines name a customer or a vendor, so the Name column shows in the
// seeded book. Created after the customers and vendors they name. A customer fixture id
// holds `_`, so `customerIds` maps it to the created customer; a vendor keeps its
// fixture id (seedVendors).
const PARTY_ENTRY_DAYS = ['10-20', '10-14']

async function seedPartyEntries(
    pb: PocketBase,
    ctx: SeedContext,
    ids: Map<string, string>,
    customerIds: Map<string, string>
) {
    const year = new Date().getFullYear()
    for (const [index, seedEntry] of GENERAL_LEDGER_PARTY_SEED.entries()) {
        const lines = seedEntry.lines.map(line => {
            const account = ids.get(line.account)
            const customer = line.customer ? customerIds.get(line.customer) : ''
            if (account === undefined || customer === undefined) {
                throw new Error(
                    `seed: party entry "${seedEntry.memo}" names account ${line.account} or customer ${line.customer}, which was not created`
                )
            }
            return {
                account,
                debit: line.debit,
                credit: line.credit,
                memo: line.memo,
                customer,
                vendor: line.vendor,
            }
        })
        await postSeedJournalEntry(pb, ctx, {
            date: `${year}-${PARTY_ENTRY_DAYS[index]}`,
            memo: seedEntry.memo,
            lines,
        })
    }
}

interface SeedJournalLine {
    account: string
    debit: number
    credit: number
    memo?: string
    customer: string
    vendor?: string
}

// A draft manual journal entry with its lines in the given order, then posted. Each line
// names created records (account, customer), not seed keys or fixture ids.
async function postSeedJournalEntry(
    pb: PocketBase,
    ctx: SeedContext,
    entry: { date: string; memo: string; lines: SeedJournalLine[] }
): Promise<void> {
    const created = await pb.collection('books_journal_entries').create({
        date: entry.date,
        memo: entry.memo,
        status: 'draft',
        doc_type: 'journal',
        origin: 'manual',
        created_by: ctx.user.id,
    })
    for (const [position, line] of entry.lines.entries()) {
        await pb.collection('books_journal_lines').create({ entry: created.id, ...line, position })
    }
    await postSeedDraft(pb, created.id, ctx.user.id)
}

// The Customer Balance's seed rows (CUSTOMER_BALANCE_SEED, plan D2): an invoice for the
// sub-customer Harborview Kitchen, one for the long-named St. Jude gala, an Accounts
// receivable entry with no customer, and one that names the inactive Old Mill Bakery. The
// invoices are created as seedInvoices creates one (draft, one untaxed item line, then the
// post); the entries as seedPartyEntries creates one. `ids` maps a seed account key to the
// created account; `customerIds` maps a customer-form fixture id to the created customer.
export async function seedCustomerBalance(
    pb: PocketBase,
    ctx: SeedContext,
    ids: Map<string, string>,
    customerIds: Map<string, string>
): Promise<void> {
    const { kitchenInvoice, galaInvoice, noCustomerEntry, inactiveEntry } = CUSTOMER_BALANCE_SEED
    for (const invoice of [kitchenInvoice, galaInvoice]) {
        await postCustomerBalanceInvoice(pb, ctx, customerIds, invoice)
    }
    await postCustomerBalanceEntry(pb, ctx, ids, '', noCustomerEntry)

    const oldMill = customerIds.get(inactiveEntry.customer)
    if (oldMill === undefined) {
        throw new Error(
            `seed: customer balance entry names customer ${inactiveEntry.customer}, which was not created`
        )
    }
    // The line guard (checkLineParty, server/lines.go) refuses a new line that names an
    // inactive customer, so Old Mill Bakery is made active for the post and inactive again
    // after it, as retireSeededTax retires rates after the documents under them.
    await pb.collection('books_customers').update(oldMill, { inactive: false })
    await postCustomerBalanceEntry(pb, ctx, ids, oldMill, inactiveEntry)
    await pb.collection('books_customers').update(oldMill, { inactive: true })
}

// The sales reports' seed row (SALES_REPORTS_SEED, plan D4): the one sale of an inactive
// product, a posted sales receipt of Fax line setup for the inactive Old Mill Bakery, with
// no tax rate, deposited where the seeded posted receipt with a customer deposits. The
// line guard refuses an inactive product (server/products.go) and the document guard an
// inactive customer (checkLineParty, server/lines.go), so both are made active for the
// post and inactive again after it, as seedCustomerBalance does. Then the seeded family
// (seedSalesFamily). `accountIds` maps a seed
// account number to the created account; `customerIds` maps a customer-form fixture id to
// the created customer.
export async function seedSalesReports(
    pb: PocketBase,
    ctx: SeedContext,
    accountIds: Map<string, string>,
    customerIds: Map<string, string>
): Promise<void> {
    const sale = SALES_REPORTS_SEED.inactiveSale
    const customer = customerIds.get(sale.customerId)
    if (customer === undefined) {
        throw new Error(
            `seed: sales reports receipt names customer ${sale.customerId}, which was not created`
        )
    }
    const withCustomer = SALES_RECEIPTS.find(row => row.id === SALES_RECEIPT_SEED_IDS[0])
    const number = DEPOSIT_ACCOUNTS.find(row => row.id === withCustomer?.deposit_to)?.number
    const depositTo = number === undefined ? undefined : accountIds.get(number)
    if (depositTo === undefined) {
        throw new Error('seed: the sales reports receipt has no deposit account')
    }
    await pb.collection('books_customers').update(customer, { inactive: false })
    await pb.collection('books_products').update(sale.productId, { inactive: false })
    const created = await pb.collection('books_sales_receipts').create({
        customer,
        status: 'draft',
        date: sale.date,
        payment_method: 'check',
        deposit_to: depositTo,
        memo: sale.memo,
    })
    await pb.collection('books_sales_receipt_lines').create({
        sales_receipt: created.id,
        position: 0,
        kind: 'item',
        product: sale.productId,
        quantity: 1,
        rate: sale.cents,
        taxable: false,
    })
    await postSeedDocument(pb, 'books_sales_receipts', created.id, ctx.user.id)
    await pb.collection('books_products').update(sale.productId, { inactive: true })
    await pb.collection('books_customers').update(customer, { inactive: true })
    await seedSalesFamily(pb, ctx, depositTo)
}

// SALES_REPORTS_SEED.family: the parent and its two sub-customers, each with one posted
// sales receipt, deposited where the receipt above deposits.
async function seedSalesFamily(pb: PocketBase, ctx: SeedContext, depositTo: string) {
    const { yearsAgo, day, memo, productId, parent, small, big } = SALES_REPORTS_SEED.family
    const date = `${new Date().getFullYear() - yearsAgo}-${day}`
    const parentRow = await pb
        .collection('books_customers')
        .create({ display_name: parent.name, parent: '' })
    const buyers: { id: string; cents: number }[] = [{ id: parentRow.id, cents: parent.cents }]
    for (const sub of [small, big]) {
        const row = await pb
            .collection('books_customers')
            .create({ display_name: sub.name, parent: parentRow.id })
        buyers.push({ id: row.id, cents: sub.cents })
    }
    for (const buyer of buyers) {
        const created = await pb.collection('books_sales_receipts').create({
            customer: buyer.id,
            status: 'draft',
            date,
            payment_method: 'check',
            deposit_to: depositTo,
            memo,
        })
        await pb.collection('books_sales_receipt_lines').create({
            sales_receipt: created.id,
            position: 0,
            kind: 'item',
            product: productId,
            quantity: 1,
            rate: buyer.cents,
            taxable: false,
        })
        await postSeedDocument(pb, 'books_sales_receipts', created.id, ctx.user.id)
    }
}

// A/R Aging's seed rows (AR_AGING_SEED, spec §4 Seed): one more posted invoice, a part
// payment on the seeded gala invoice and one payment applied to no invoice, with fixed
// 2026 dates so that the seeded book fills several age columns. A customer is named by
// its display name in CUSTOMERS; `customerIds` maps a customer-form fixture id to the
// created customer, and `accountIds` maps a seed account number to the created account.
export async function seedArAging(
    pb: PocketBase,
    ctx: SeedContext,
    accountIds: Map<string, string>,
    customerIds: Map<string, string>
): Promise<void> {
    const { invoice, partPayment, unappliedPayment } = AR_AGING_SEED
    await postCustomerBalanceInvoice(
        pb,
        ctx,
        customerIds,
        { ...invoice, customer: arAgingFixtureId(invoice.customer) },
        { due_date: invoice.due_date, terms: 'net_30' }
    )

    const gala = arAgingCustomer(customerIds, partPayment.customer)
    const galaInvoice = await pb.collection('books_invoices').getFirstListItem<{ id: string }>(
        pb.filter('memo = {:memo} && customer = {:customer} && status = "posted"', {
            memo: CUSTOMER_BALANCE_SEED.galaInvoice.memo,
            customer: gala,
        }),
        { fields: 'id' }
    )
    await postArAgingPayment(pb, ctx, accountIds, customerIds, partPayment, galaInvoice.id)
    await postArAgingPayment(pb, ctx, accountIds, customerIds, unappliedPayment)
}

// A/P Aging's seed rows (AP_AGING_SEED, spec §4.5 Seed, plan decision D2), all of Harbor
// Freight Logistics: a bill posted through the writes seedVendorCreditApplications makes
// for VENDOR_CREDIT_SEED_BILL (the draft with the vendor's terms and address, one account
// line, then the post); a part payment of that bill in one batch, as seedBillPayments
// writes a payment (the payment created posted with its one line; the server posts it); a
// vendor credit through the writes seedVendorCredits makes (the draft, one account line,
// then the post); and part of the credit applied to the bill through the apply dialog's
// REST create. The server numbers the documents, writes their entries and lowers both
// balances. `accountIds` maps a seed account number to the created account.
export async function seedApAging(
    pb: PocketBase,
    ctx: SeedContext,
    accountIds: Map<string, string>
): Promise<void> {
    const { bill, partPayment, credit } = AP_AGING_SEED
    const vendor = VENDORS.find(row => row.id === bill.vendor)
    if (vendor === undefined) {
        throw new Error(`seed: A/P aging vendor ${bill.vendor} is not in VENDORS`)
    }
    if (!VENDORS.some(row => row.id === credit.vendor)) {
        throw new Error(`seed: A/P aging vendor ${credit.vendor} is not in VENDORS`)
    }

    const createdBill = await pb.collection('books_bills').create({
        vendor: bill.vendor,
        status: 'draft',
        date: bill.date,
        due_date: bill.due_date,
        terms: vendor.terms,
        ref_no: bill.ref_no,
        memo: bill.memo,
        mailing_address: vendor.address,
    })
    await pb.collection('books_bill_lines').create({
        bill: createdBill.id,
        position: 0,
        kind: 'account',
        account: seededAccountId(accountIds, bill.accountNumber, 'the A/P aging bill'),
        amount: bill.cents,
    })
    await postSeedDocument(pb, 'books_bills', createdBill.id, ctx.user.id)

    const batch = pb.createBatch()
    batch.collection('books_bill_payments').create({
        id: partPayment.id,
        vendor: bill.vendor,
        paid_from: seededAccountId(
            accountIds,
            partPayment.paidFromNumber,
            'the A/P aging bill payment'
        ),
        payment_method: partPayment.payment_method,
        reference_no: partPayment.reference_no,
        status: 'posted',
        date: partPayment.date,
        posted_by: ctx.user.id,
    })
    batch.collection('books_bill_payment_lines').create({
        id: partPayment.lineId,
        payment: partPayment.id,
        bill: createdBill.id,
        amount: partPayment.cents,
        position: 0,
    })
    await batch.send()

    const createdCredit = await pb.collection('books_vendor_credits').create({
        vendor: credit.vendor,
        status: 'draft',
        date: credit.date,
        ref_no: credit.ref_no,
        memo: credit.memo,
    })
    await pb.collection('books_vendor_credit_lines').create({
        vendor_credit: createdCredit.id,
        position: 0,
        kind: 'account',
        account: seededAccountId(accountIds, credit.accountNumber, 'the A/P aging vendor credit'),
        amount: credit.cents,
    })
    await postSeedDocument(pb, 'books_vendor_credits', createdCredit.id, ctx.user.id)

    await pb.collection('books_vendor_credit_applications').create({
        vendor_credit: createdCredit.id,
        bill: createdBill.id,
        amount: credit.appliedCents,
        date: credit.appliedDate,
        applied_by: ctx.user.id,
    })
}

// The Vendor Balance's seed rows (VENDOR_BALANCE_SEED, plan D2, D3): a posted journal
// entry on Accounts payable that names no vendor (the No vendor row), then one that names
// the inactive Old Town Print Shop (a muted row). The seed chart has no Accounts payable
// account: the server makes it on the first bill post, so it is read by its type.
// `accountIds` maps a seed account number to the created account.
export async function seedVendorBalance(
    pb: PocketBase,
    ctx: SeedContext,
    accountIds: Map<string, string>
): Promise<void> {
    const payable = await payableAccountId(pb)
    const { noVendorEntry, inactiveEntry } = VENDOR_BALANCE_SEED
    const noVendorOther = vendorBalanceOther(accountIds, noVendorEntry)
    const inactiveOther = vendorBalanceOther(accountIds, inactiveEntry)

    await postVendorBalanceEntry(pb, ctx, payable, noVendorOther, noVendorEntry)
    // The line guard (checkLineParty, server/lines.go) refuses a new line that names an
    // inactive vendor, so Old Town Print Shop is made active for the post and inactive
    // again after it, as seedCustomerBalance does for Old Mill Bakery.
    await pb.collection('books_vendors').update(inactiveEntry.vendor, { inactive: false })
    await postVendorBalanceEntry(pb, ctx, payable, inactiveOther, inactiveEntry)
    await pb.collection('books_vendors').update(inactiveEntry.vendor, { inactive: true })
}

// The Expenses by Vendor's seed row (EXPENSES_BY_VENDOR_SEED, plan D5): one posted journal
// entry on 6200 Software Subscriptions that nets to zero, with a debit naming the inactive
// Coastal Coffee Roasters, a debit naming the long-named Willamette vendor and a credit
// naming no vendor. `accountIds` maps a seed account number to the created account.
export async function seedExpensesByVendor(
    pb: PocketBase,
    ctx: SeedContext,
    accountIds: Map<string, string>
): Promise<void> {
    const { date, memo, lines } = EXPENSES_BY_VENDOR_SEED
    const seedLines = lines.map(line => {
        const account = accountIds.get(line.account)
        if (account === undefined) {
            throw new Error(
                `seed: expenses by vendor entry "${memo}" names account ${line.account}, which was not created`
            )
        }
        return {
            account,
            debit: line.debit,
            credit: line.credit,
            customer: '',
            vendor: line.vendor,
        }
    })
    const vendors = await seededVendorRows(pb, `expenses by vendor entry "${memo}"`, lines)
    const inactive = vendors.filter(row => row.inactive)
    // The line guard (checkLineParty, server/lines.go) refuses a new line that names an
    // inactive vendor, so Coastal Coffee Roasters is made active for the post and inactive
    // again after it, as seedVendorBalance does for Old Town Print Shop. The restore runs
    // also when the post fails, so a failed seed leaves no inactive vendor active.
    for (const row of inactive) {
        await pb.collection('books_vendors').update(row.id, { inactive: false })
    }
    try {
        await postSeedJournalEntry(pb, ctx, { date, memo, lines: seedLines })
    } finally {
        for (const row of inactive) {
            await pb.collection('books_vendors').update(row.id, { inactive: true })
        }
    }
}

// The created vendor rows that a seed row names, read before any write so that a vendor
// the seed did not create gives the seed's own error, not PocketBase's relation error on
// the line. `owner` names the seed row in that error.
async function seededVendorRows(
    pb: PocketBase,
    owner: string,
    lines: readonly { vendor: string }[]
): Promise<{ id: string; inactive: boolean }[]> {
    const ids = [...new Set(lines.map(line => line.vendor).filter(id => id !== ''))]
    const params = Object.fromEntries(ids.map((id, i) => [`v${i}`, id]))
    const filter = ids.map((_, i) => `id = {:v${i}}`).join(' || ')
    const rows = await pb
        .collection('books_vendors')
        .getFullList<{ id: string; inactive: boolean }>({ filter: pb.filter(filter, params) })
    const missing = ids.filter(id => !rows.some(row => row.id === id))
    if (missing.length > 0) {
        throw new Error(`seed: ${owner} names vendor ${missing.join(', ')}, which was not created`)
    }
    return rows
}

// The 1099 report's seed rows (REPORT_1099_SEED, plan D5): one posted journal entry that
// gives the 1099 vendors their payments by box, then one posted expense of Jamal Okafor by
// credit card from 2100, saved through the writes seedExpenses makes, so the server posts
// it and marks its entry as a card payment. Every account and vendor is checked before the
// first write. `accountIds` maps a seed account number to the created account.
export async function seedForm1099(
    pb: PocketBase,
    ctx: SeedContext,
    accountIds: Map<string, string>
): Promise<void> {
    const { entry, cardExpense } = REPORT_1099_SEED
    const entryOwner = `1099 entry "${entry.memo}"`
    const expenseOwner = `1099 expense "${cardExpense.lines[0]?.description ?? ''}"`
    const seedLines = entry.lines.map(line => ({
        account: seededAccountId(accountIds, line.account, entryOwner),
        debit: line.debit,
        credit: line.credit,
        customer: '',
        vendor: line.vendor,
    }))
    const paidFrom = seededAccountId(accountIds, cardExpense.paid_from, expenseOwner)
    const expenseLines = cardExpense.lines.map(line => ({
        ...line,
        account: seededAccountId(accountIds, line.account, expenseOwner),
    }))
    const vendors = await seededVendorRows(pb, entryOwner, [...entry.lines, cardExpense])
    const inactive = vendors.filter(row => row.inactive)
    // The line guard (checkLineParty, server/lines.go) refuses a new line that names an
    // inactive vendor, so Old Town Print Shop is made active for the post and inactive
    // again after it, also when the post fails, as seedExpensesByVendor does.
    for (const row of inactive) {
        await pb.collection('books_vendors').update(row.id, { inactive: false })
    }
    try {
        await postSeedJournalEntry(pb, ctx, {
            date: entry.date,
            memo: entry.memo,
            lines: seedLines,
        })
    } finally {
        for (const row of inactive) {
            await pb.collection('books_vendors').update(row.id, { inactive: true })
        }
    }

    const created = await pb.collection('books_expenses').create({
        vendor: cardExpense.vendor,
        status: 'draft',
        date: cardExpense.date,
        paid_from: paidFrom,
        payment_method: cardExpense.payment_method,
    })
    for (const [position, line] of expenseLines.entries()) {
        await pb
            .collection('books_expense_lines')
            .create({ expense: created.id, position, ...line })
    }
    await postSeedDocument(pb, 'books_expenses', created.id, ctx.user.id)
}

// The book's Accounts payable account. Only "no row" becomes the seed's error; any other
// failure of the read passes as it is.
async function payableAccountId(pb: PocketBase): Promise<string> {
    try {
        const account = await pb
            .collection('books_accounts')
            .getFirstListItem<{ id: string }>("type = 'accounts_payable'")
        return account.id
    } catch (error) {
        if (error instanceof ClientResponseError && error.status === 404) {
            throw new Error(
                'seed: vendor balance entries need an Accounts payable account, and no bill has made one'
            )
        }
        throw error
    }
}

type VendorBalanceEntry = (typeof VENDOR_BALANCE_SEED)['noVendorEntry' | 'inactiveEntry']

function vendorBalanceOther(accountIds: Map<string, string>, entry: VendorBalanceEntry): string {
    const other = accountIds.get(entry.otherNumber)
    if (other === undefined) {
        throw new Error(
            `seed: vendor balance entry "${entry.memo}" names an account that was not created`
        )
    }
    return other
}

// A posted entry: a credit of `cents` on Accounts payable naming the entry's vendor ('' for
// none), debited to the other account.
async function postVendorBalanceEntry(
    pb: PocketBase,
    ctx: SeedContext,
    payable: string,
    other: string,
    entry: VendorBalanceEntry
): Promise<void> {
    await postSeedJournalEntry(pb, ctx, {
        date: entry.date,
        memo: entry.memo,
        lines: [
            { account: payable, debit: 0, credit: entry.cents, customer: '', vendor: entry.vendor },
            { account: other, debit: entry.cents, credit: 0, customer: '', vendor: '' },
        ],
    })
}

// The apply credit seed (APPLY_CREDIT_SEED, apply credit spec §4.5): Fox Hollow
// Vineyards' invoice of 2026-09-14, $400.00 with no sales tax, created with its fixture id
// and posted through createSeedInvoice; a credit memo of 2026-11-12 made from it, $250.00
// with no sales tax, created as a draft with its fixture id and one line, then posted;
// then $150.00 of the memo applied to the invoice on 2026-11-16 through the dialog's one
// write, a books_credit_memo_applications create with the fixture's id. The server numbers
// both documents, lowers both balances and raises the memo's `applied`. The seed sends
// applied_by itself, because the server stamps no actor for a superuser. `customerIds`
// maps a customer-form fixture id to the created customer.
export async function seedApplyCredit(
    pb: PocketBase,
    ctx: SeedContext,
    customerIds: Map<string, string>
): Promise<void> {
    const invoice = APPLY_CREDIT_INVOICES.find(row => row.id === APPLY_CREDIT_SEED.invoice)
    const memo = APPLY_CREDIT_MEMOS.find(row => row.id === APPLY_CREDIT_SEED.creditMemo)
    const application = CREDIT_MEMO_APPLICATIONS.find(
        row => row.id === APPLY_CREDIT_SEED.application
    )
    if (invoice === undefined || memo === undefined || application === undefined) {
        throw new Error('seed: APPLY_CREDIT_SEED names a row that is not in the fixture')
    }
    const customer = customerIds.get(invoice.customer)
    if (customer === undefined || customerIds.get(memo.customer) !== customer) {
        throw new Error(
            `seed: apply credit invoice ${invoice.id} names customer ${invoice.customer}, which was not created or is not the memo's`
        )
    }
    const invoiceId = await createSeedInvoice(
        pb,
        ctx,
        {
            id: invoice.id,
            customer,
            date: invoice.date,
            due_date: invoice.due_date,
            terms: invoice.terms,
            message: invoice.message,
            memo: invoice.memo,
            bill_to: invoice.bill_to,
            email: invoice.email,
        },
        [untaxedSeedLine(invoice.memo, invoice.total)]
    )
    const created = await pb.collection('books_credit_memos').create({
        id: memo.id,
        customer,
        status: 'draft',
        date: memo.date,
        bill_to: memo.bill_to,
        email: memo.email,
        message: memo.message,
        memo: memo.memo,
        invoice: invoiceId,
    })
    await pb.collection('books_credit_memo_lines').create({
        credit_memo: created.id,
        ...untaxedSeedLine(memo.memo, memo.total),
    })
    await postSeedDocument(pb, 'books_credit_memos', created.id, ctx.user.id)
    await pb.collection('books_credit_memo_applications').create({
        id: application.id,
        credit_memo: created.id,
        invoice: invoiceId,
        amount: application.amount,
        date: application.date,
        applied_by: ctx.user.id,
    })
}

// One untaxed item line of the bookkeeping product for `cents`: the one line of the
// write-off seed's invoice and of the apply credit seed's invoice and credit memo.
function untaxedSeedLine(description: string, cents: number) {
    return {
        position: 0,
        kind: 'item' as const,
        product: 'prodbookkeep001',
        description,
        quantity: 1,
        rate: cents,
        percent_ppm: 0,
        taxable: false,
    }
}

type ArAgingPayment = (typeof AR_AGING_SEED)['partPayment' | 'unappliedPayment']

// A posted payment as seedPayments posts one: a draft, its application to `invoice` for
// the payment's whole amount when one is named, then the post. With no invoice the
// server posts the whole amount as credited.
async function postArAgingPayment(
    pb: PocketBase,
    ctx: SeedContext,
    accountIds: Map<string, string>,
    customerIds: Map<string, string>,
    payment: ArAgingPayment,
    invoice?: string
): Promise<void> {
    const customer = arAgingCustomer(customerIds, payment.customer)
    const depositTo = seededAccountId(
        accountIds,
        payment.depositNumber,
        `A/R aging payment "${payment.memo}"`
    )
    const created = await pb.collection('books_payments').create({
        customer,
        status: 'draft',
        date: payment.date,
        payment_method: payment.payment_method,
        reference_no: payment.reference_no,
        deposit_to: depositTo,
        amount: payment.cents,
        memo: payment.memo,
    })
    if (invoice !== undefined) {
        await pb.collection('books_payment_applications').create({
            payment: created.id,
            invoice,
            amount: payment.cents,
            position: 0,
        })
    }
    await pb
        .collection('books_payments')
        .update(created.id, { status: 'posted', posted_by: ctx.user.id })
}

// The customer-form fixture id of a seeded customer, by its display name.
function arAgingFixtureId(displayName: string): string {
    const fixture = CUSTOMERS.find(row => row.display_name === displayName)
    if (fixture === undefined) {
        throw new Error(`seed: A/R aging names customer ${displayName}, which is not in CUSTOMERS`)
    }
    return fixture.id
}

// The created id of a seeded customer, by its display name.
function arAgingCustomer(customerIds: Map<string, string>, displayName: string): string {
    const customer = customerIds.get(arAgingFixtureId(displayName))
    if (customer === undefined) {
        throw new Error(`seed: A/R aging names customer ${displayName}, which was not created`)
    }
    return customer
}

// `customer` is a customer-form fixture id: the customer balance seed's, or the one
// seedArAging finds by display name.
type CustomerBalanceInvoice = Pick<BooksInvoices, 'date' | 'memo'> & {
    customer: string
    cents: number
}

// A posted invoice of one untaxed item line, due on receipt unless `due` gives its due
// date and terms.
async function postCustomerBalanceInvoice(
    pb: PocketBase,
    ctx: SeedContext,
    customerIds: Map<string, string>,
    invoice: CustomerBalanceInvoice,
    due: Pick<BooksInvoices, 'due_date' | 'terms'> = {
        due_date: invoice.date,
        terms: 'due_on_receipt',
    }
): Promise<void> {
    const customer = customerIds.get(invoice.customer)
    if (customer === undefined) {
        throw new Error(
            `seed: customer balance invoice "${invoice.memo}" names customer ${invoice.customer}, which was not created`
        )
    }
    const created = await pb.collection('books_invoices').create({
        customer,
        status: 'draft',
        date: invoice.date,
        due_date: due.due_date,
        terms: due.terms,
        memo: invoice.memo,
    })
    await pb.collection('books_invoice_lines').create({
        invoice: created.id,
        position: 0,
        kind: 'item',
        product: 'prodbookkeep001',
        quantity: 1,
        rate: invoice.cents,
        taxable: false,
    })
    await postSeedDocument(pb, 'books_invoices', created.id, ctx.user.id)
}

type CustomerBalanceEntry = (typeof CUSTOMER_BALANCE_SEED)['noCustomerEntry' | 'inactiveEntry']

// A posted entry: a debit of `cents` on Accounts receivable naming `customer` ('' for
// none), credited to Consulting Income.
async function postCustomerBalanceEntry(
    pb: PocketBase,
    ctx: SeedContext,
    ids: Map<string, string>,
    customer: string,
    entry: CustomerBalanceEntry
): Promise<void> {
    const receivable = ids.get('receivable')
    const consulting = ids.get('consulting')
    if (receivable === undefined || consulting === undefined) {
        throw new Error(
            `seed: customer balance entry "${entry.memo}" names an account that was not created`
        )
    }
    await postSeedJournalEntry(pb, ctx, {
        date: entry.date,
        memo: entry.memo,
        lines: [
            { account: receivable, debit: entry.cents, credit: 0, customer },
            { account: consulting, debit: 0, credit: entry.cents, customer: '' },
        ],
    })
}

// A section longer than the General Ledger's first page of 200 lines, so its paging
// is reached in the seeded book.
async function seedLongSection(pb: PocketBase, ctx: SeedContext, ids: Map<string, string>) {
    const { account, offset, dates, linesPerEntry, cents, memo } = GENERAL_LEDGER_LONG_SECTION
    const debits: SeedLine[] = Array.from({ length: linesPerEntry }, () => [account, cents, 0])
    const lines: SeedLine[] = [...debits, [offset, 0, linesPerEntry * cents]]
    for (const date of dates) {
        await postEntry(pb, ctx, ids, { date, memo, lines })
    }
}

// Dated today, after the close date books-settings.spec.ts holds on the shared e2e DB.
// Line 0 credits From and line 1 debits To, the order server/transfers.go checks.
async function seedTransfer(pb: PocketBase, ctx: SeedContext, accountIds: Map<string, string>) {
    const from = accountIds.get(TRANSFER_SEED.fromNumber)
    const to = accountIds.get(TRANSFER_SEED.toNumber)
    if (from === undefined || to === undefined) {
        throw new Error(
            `seed: the seed transfer names ${TRANSFER_SEED.fromNumber} and ${TRANSFER_SEED.toNumber}, one of which was not created`
        )
    }
    const created = await pb.collection('books_journal_entries').create({
        date: isoDay(new Date()),
        memo: TRANSFER_SEED.memo,
        status: 'draft',
        doc_type: 'transfer',
        origin: 'manual',
        created_by: ctx.user.id,
    })
    const lines = [
        [from, 0, TRANSFER_SEED.amount],
        [to, TRANSFER_SEED.amount, 0],
    ] as const
    for (const [position, [account, debit, credit]] of lines.entries()) {
        await pb
            .collection('books_journal_lines')
            .create({ entry: created.id, account, debit, credit, position })
    }
    await postSeedDraft(pb, created.id, ctx.user.id)
}

// Through the REST create, so the server's upload hook validates and stamps the file the
// way an upload from the app is stamped. The superuser attributes it to the seeded user.
async function seedBanking(pb: PocketBase, ctx: SeedContext, accountIds: Map<string, string>) {
    const connectionIds = new Map<string, string>()
    for (const seedConnection of BANK_SEED.connections) {
        const account = accountIds.get(seedConnection.accountNumber)
        if (account === undefined) {
            throw new Error(
                `seed: bank connection names account ${seedConnection.accountNumber}, which was not created`
            )
        }
        const connection = await pb.collection('books_bank_connections').create({
            account,
            institution: seedConnection.institution,
            account_mask: seedConnection.account_mask,
            created_by: ctx.user.id,
        })
        connectionIds.set(seedConnection.accountNumber, connection.id)
        for (const seedFile of seedConnection.files) {
            await pb.collection('books_bank_files').create({
                connection: connection.id,
                uploaded_by: ctx.user.id,
                file: new File([seedFile.text], seedFile.name, { type: 'text/csv' }),
            })
        }
    }
    // The card statement stays waiting to import; the parser stamps its ledger balance.
    const statement = BANK_IMPORT_SEED_STATEMENT
    const cardConnection = connectionIds.get(statement.accountNumber)
    if (cardConnection === undefined) {
        throw new Error(
            `seed: bank statement names the connection of account ${statement.accountNumber}, which was not created`
        )
    }
    await pb.collection('books_bank_files').create({
        connection: cardConnection,
        uploaded_by: ctx.user.id,
        file: new File([statement.text], statement.name, { type: 'application/x-ofx' }),
    })
    await seedReviewStatement(pb, ctx, connectionIds)
}

// The parser's output as the upload hook stored it (server/bank_contents.go): one row per
// transaction, each with its file line. Read here without lib/bank-import.ts, which pulls
// form code into the seed graph.
function contentLines(rows: unknown): number[] {
    if (!Array.isArray(rows)) throw new Error('seed: the review statement has no parsed rows')
    return rows.map((row: unknown) => {
        if (typeof row !== 'object' || row === null || !('line' in row)) {
            throw new Error('seed: a parsed row of the review statement has no line')
        }
        const { line } = row
        if (typeof line !== 'number') {
            throw new Error('seed: a parsed row of the review statement has no line')
        }
        return line
    })
}

// Uploads and imports the For review statement on 1000 Business Checking, through the same
// upload and import hooks the app uses, then excludes four of its rows, so the e2e book and
// the help screenshots show For review and Excluded lists. seedBankMatch later moves one row
// to Reviewed by a match.
async function seedReviewStatement(
    pb: PocketBase,
    ctx: SeedContext,
    connectionIds: Map<string, string>
) {
    const statement = REVIEW_SEED_STATEMENT
    const connection = connectionIds.get(statement.accountNumber)
    if (connection === undefined) {
        throw new Error(
            `seed: review statement names the connection of account ${statement.accountNumber}, which was not created`
        )
    }
    const file = await pb.collection('books_bank_files').create({
        connection,
        uploaded_by: ctx.user.id,
        file: new File([statement.text], statement.name, { type: 'application/x-ofx' }),
    })
    const contents = await pb
        .collection('books_bank_file_contents')
        .getFirstListItem(pb.filter('file = {:f}', { f: file.id }))
    // The OFX fields of an import (lib/bank-import-form.ts OFX_IMPORT_FIELDS): OFX needs no
    // column mapping.
    await pb.collection('books_bank_imports').create({
        file: file.id,
        lines: contentLines(contents.rows),
        created_by: ctx.user.id,
        header_row: false,
        date_column: 0,
        date_format: '',
        description_column: 0,
        amount_columns: '',
        amount_column: 0,
        money_in_column: 0,
        money_out_column: 0,
        amount_sign: '',
    })
    const transactions = await pb.collection('books_bank_transactions').getFullList({
        filter: pb.filter('connection = {:c} && file = {:f}', { c: connection, f: file.id }),
    })
    const excluded = new Set<string>(statement.excludedFitids)
    const toExclude = transactions.filter(txn => excluded.has(txn.fitid))
    if (toExclude.length !== excluded.size) {
        throw new Error(
            `seed: the review import holds ${toExclude.length} of the ${excluded.size} rows to exclude`
        )
    }
    for (const txn of toExclude) {
        await pb.collection('books_bank_transactions').update(txn.id, { status: 'excluded' })
    }
}

// Two of the review statement's last three lines each fit one Books transaction the seed
// posted on 1000 Business Checking: PACIFIC POWER AUTOPAY stays For review with its one
// suggestion, and ONLINE BILL PAY 0915 is matched through the same create hook the app
// uses, so the Reviewed tab has a matched row. The last line, DROPBOX BUSINESS, is
// categorized through the categorization create hook (server/bank_categorize.go), which
// posts its journal entry and moves it to Reviewed, so the Reviewed tab has an added row.
// The superuser attributes the match and the categorization to the seeded user.
export async function seedBankMatch(
    pb: PocketBase,
    ctx: SeedContext,
    accountIds: Map<string, string>
) {
    const statement = REVIEW_SEED_STATEMENT
    const onlySuggestion = async (fitid: string) => {
        const txn = await pb
            .collection('books_bank_transactions')
            .getFirstListItem(pb.filter('fitid = {:f}', { f: fitid }))
        const rows = await pb.collection('books_bank_match_suggestions').getFullList({
            filter: pb.filter('bank_transaction = {:t}', { t: txn.id }),
        })
        const [row] = rows
        if (rows.length !== 1 || row === undefined) {
            throw new Error(
                `seed: bank transaction ${fitid} has ${rows.length} match suggestions, want 1`
            )
        }
        return { txn: txn.id, line: String(row.line) }
    }
    await onlySuggestion(statement.suggestedFitid)
    const matched = await onlySuggestion(statement.matchedFitid)
    await pb.collection('books_bank_matches').create({
        bank_transaction: matched.txn,
        lines: [matched.line],
        created_by: ctx.user.id,
    })
    const categorized = await pb
        .collection('books_bank_transactions')
        .getFirstListItem(pb.filter('fitid = {:f}', { f: statement.categorizedFitid }))
    const account = seededAccountId(
        accountIds,
        statement.categorizedAccountNumber,
        `bank transaction ${statement.categorizedFitid}`
    )
    await pb.collection('books_bank_categorizations').create({
        bank_transaction: categorized.id,
        kind: 'categorize',
        memo: statement.categorizedDescription,
        lines: [{ account, amount: statement.categorizedAmountCents, memo: '' }],
        created_by: ctx.user.id,
    })
}

// The ids of the General Ledger long section's lines on `savings` (seedLongSection, which
// runs before seedReconcile): the 130 debits of each posted "Daily sweep" entry.
async function longSectionLines(pb: PocketBase, savings: string): Promise<string[]> {
    const { dates, memo, linesPerEntry } = GENERAL_LEDGER_LONG_SECTION
    const ids: string[] = []
    for (const date of dates) {
        const entries = await pb.collection('books_journal_entries').getFullList<{ id: string }>({
            filter: pb.filter('memo = {:memo} && date = {:date} && status = "posted"', {
                memo,
                date,
            }),
        })
        for (const entry of entries) {
            const lines = await pb.collection('books_journal_lines').getFullList<{ id: string }>({
                filter: pb.filter('entry = {:entry} && account = {:account}', {
                    entry: entry.id,
                    account: savings,
                }),
            })
            ids.push(...lines.map(line => line.id))
        }
    }
    const expected = dates.length * linesPerEntry
    if (ids.length !== expected) {
        throw new Error(
            `seed: the reconcile seed finds ${ids.length} long section lines on 1010, want ${expected}`
        )
    }
    return ids
}

// Reconcile spec §4 "Fixture and seed": posts the four RECONCILE_SEED entries on 1010
// Business Savings (debit 1010, credit 3000 Owner's Equity), finishes one reconciliation
// that clears the General Ledger long section's 260 sweep lines on 1010 and the first two
// entries, and leaves one in progress that clears the third. Every write
// goes through the collection API, so the Go hooks (server/reconcile.go) stamp the
// beginning balance, the cleared sums, the currency and each cleared row's line fields;
// the seed sends none of them. It sends the people (created_by on each create,
// finished_by and finished_by_name on the finish): it writes as superuser, and the
// request hooks keep a superuser's value, so the seed names its user. The finished reconciliation's fixed id is how
// a second run knows it ran.
export async function seedReconcile(
    pb: PocketBase,
    ctx: SeedContext,
    accountIds: Map<string, string>
): Promise<void> {
    const seed = RECONCILE_SEED
    const done = await pb
        .collection('books_reconciliations')
        .getList(1, 1, { filter: pb.filter('id = {:id}', { id: seed.finished.id }) })
    if (done.totalItems > 0) return
    const savings = seededAccountId(accountIds, seed.accountNumber, 'the reconcile seed')
    // postEntry reads the accounts by key; here the keys are the account numbers.
    seededAccountId(accountIds, '3000', 'the reconcile seed')
    const lineIds: string[] = []
    for (const entry of seed.entries) {
        const entryId = await postEntry(pb, ctx, accountIds, {
            date: entry.date,
            memo: entry.memo,
            lines: [
                [seed.accountNumber, entry.amount, 0],
                ['3000', 0, entry.amount],
            ],
        })
        const line = await pb.collection('books_journal_lines').getFirstListItem<{ id: string }>(
            pb.filter('entry = {:entry} && account = {:account}', {
                entry: entryId,
                account: savings,
            })
        )
        lineIds.push(line.id)
    }
    const sweepLines = await longSectionLines(pb, savings)
    const reconciliations = pb.collection('books_reconciliations')
    const cleared = pb.collection('books_reconciliation_lines')
    const clear = async (reconciliation: string, indexes: readonly number[]) => {
        for (const index of indexes) {
            const line = lineIds[index]
            if (line === undefined) {
                throw new Error(
                    `seed: the reconcile seed clears entry ${index}, which it did not post`
                )
            }
            await cleared.create({ reconciliation, line })
        }
    }
    await reconciliations.create({
        id: seed.finished.id,
        account: savings,
        statement_date: seed.finished.statement_date,
        statement_balance: seed.finished.statement_balance,
        status: 'in_progress',
        created_by: ctx.user.id,
    })
    for (const line of sweepLines) {
        await cleared.create({ reconciliation: seed.finished.id, line })
    }
    await clear(seed.finished.id, seed.finished.clears)
    await reconciliations.update(seed.finished.id, {
        status: 'finished',
        finished_by: ctx.user.id,
        finished_by_name: ctx.user.name,
    })
    await reconciliations.create({
        id: seed.inProgress.id,
        account: savings,
        statement_date: seed.inProgress.statement_date,
        statement_balance: seed.inProgress.statement_balance,
        status: 'in_progress',
        created_by: ctx.user.id,
    })
    await clear(seed.inProgress.id, seed.inProgress.clears)
}

// Reconciliation report spec §4 "Fixture and seed": posts the three
// RECONCILIATION_REPORT_SEED entries on 2100 Company Card against 3000 Owner's Equity (a
// charge credits 2100, the payment debits it), then finishes two reconciliations of 2100:
// Jul 31, 2026 at $0.00 with no cleared row (its statement balance is its beginning
// balance), and Aug 31, 2026 over the three entries. Every write goes through the
// collection API as superuser, so the Go hooks (server/reconcile.go) stamp the beginning
// balance, the sums, the currency and each cleared row's line fields; the seed sends the
// people (created_by, finished_by and finished_by_name), which the hooks keep for a
// superuser. The latest's fixed id is how a second run knows it ran.
export async function seedReconciliationReport(
    pb: PocketBase,
    ctx: SeedContext,
    accountIds: Map<string, string>
): Promise<void> {
    const seed = RECONCILIATION_REPORT_SEED
    const done = await pb
        .collection('books_reconciliations')
        .getList(1, 1, { filter: pb.filter('id = {:id}', { id: seed.latest.id }) })
    if (done.totalItems > 0) return
    const card = seededAccountId(accountIds, seed.account, 'the reconciliation report seed')
    // postEntry reads the accounts by key; here the keys are the account numbers.
    seededAccountId(accountIds, '3000', 'the reconciliation report seed')
    const lineIds: string[] = []
    for (const entry of seed.entries) {
        const charge = 'charge' in entry ? entry.charge : 0
        const payment = 'payment' in entry ? entry.payment : 0
        const entryId = await postEntry(pb, ctx, accountIds, {
            date: entry.date,
            memo: entry.memo,
            lines: [
                [seed.account, payment, charge],
                ['3000', charge, payment],
            ],
        })
        const line = await pb.collection('books_journal_lines').getFirstListItem<{ id: string }>(
            pb.filter('entry = {:entry} && account = {:account}', {
                entry: entryId,
                account: card,
            })
        )
        lineIds.push(line.id)
    }
    const reconciliations = pb.collection('books_reconciliations')
    const finish = { status: 'finished', finished_by: ctx.user.id, finished_by_name: ctx.user.name }
    for (const statement of [seed.earlier, seed.latest]) {
        await reconciliations.create({
            id: statement.id,
            account: card,
            statement_date: statement.statement_date,
            statement_balance: statement.statement_balance,
            status: 'in_progress',
            created_by: ctx.user.id,
        })
        if (statement.id === seed.latest.id) {
            for (const line of lineIds) {
                await pb
                    .collection('books_reconciliation_lines')
                    .create({ reconciliation: statement.id, line })
            }
        }
        await reconciliations.update(statement.id, finish)
    }
}

// Statements spec §4.7: two saved, unsent statements of Harborview Kitchen (one Balance
// forward, one Open items), through the collection's create. The create guard
// (server/statements.go) sets the number, the sequence, the balance and the currency and
// refuses a client value of any of them or of the sent fields, so the seed sends only the
// fixture's columns. `customerIds` maps a customer-form fixture id to the created customer.
export async function seedStatements(
    pb: PocketBase,
    customerIds: Map<string, string>
): Promise<void> {
    for (const row of STATEMENT_SEED) {
        const customer = customerIds.get(row.customer)
        if (customer === undefined) {
            throw new Error(`seed: statement names customer ${row.customer}, which was not created`)
        }
        await pb.collection('books_statements').create({ ...row, customer })
    }
}
