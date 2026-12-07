// Synthetic invoices for the seed (seed.ts) and tests.
// Plain data: it imports other fixtures and types only, because the seed graph runs in
// plain node (tests/seed-node.test.ts).
//
// Amounts are integer minor units (cents). Quantities have at most 2 decimals. A percent
// line's percent is in parts per million of the line above (-10% = -100 000). `amount`,
// `subtotal`, `tax_total` and `total` are the values the server writes at every save:
// Qty x Rate and Percent x the amount above are rounded half away from zero to cents, and
// tax is `taxOn` per component of the header rate on the taxable total (lib/sales-tax.ts).
// tests/document-lines.test.ts holds these numbers equal to `documentTotals`.

import type { BooksInvoiceLines, BooksInvoices, BooksInvoiceTaxLines } from '../types'
import { CUSTOMER_IDS, CUSTOMERS } from './customer-form-fixture'
import { FIXTURE_BOOK_ID } from './fixture-book'
import type { PaymentTermKey } from './payment-terms'
import { PRODUCT_IDS, PRODUCTS, type ProductFixtureRecord } from './products-services-fixture'
import { fixtureToken } from './public-token-fixture'
import { TAX_IDS, TAX_RATE_ROWS } from './tax-rates-fixture'

export const INVOICE_CURRENCY = 'USD'
// "Today" for the reference captures, so default dates are stable.
export const INVOICE_TODAY = '2026-11-04'

const STAMP = '2026-11-04 09:00:00.000Z'

export type InvoiceRecord = BooksInvoices
export type InvoiceLineRecord = BooksInvoiceLines
export type InvoiceTaxLineRecord = BooksInvoiceTaxLines
export type InvoiceStatus = BooksInvoices['status']
export type InvoiceLineKind = BooksInvoiceLines['kind']

// The default terms the seed gives customers (spec §4.6: two Net 30, one Due on receipt).
export const CUSTOMER_TERMS_PATCHES = [
    { id: CUSTOMER_IDS.harborview, terms: 'net_30' },
    { id: CUSTOMER_IDS.northwind, terms: 'net_30' },
    { id: CUSTOMER_IDS.alvarez, terms: 'due_on_receipt' },
] satisfies { id: string; terms: PaymentTermKey }[]

// A percent line needs a product whose income account receives it. The product fixture
// has none, so the seed adds this Service (income 4000 Consulting Income, the seeded
// book's one income account).
export const DISCOUNT_PRODUCT_ID = 'proddiscount001'
export const INVOICE_PRODUCTS = [
    {
        id: DISCOUNT_PRODUCT_ID,
        book: FIXTURE_BOOK_ID,
        type: 'service',
        name: 'Discount',
        code: '',
        vendor_part_no: '',
        sales_description: 'Discount',
        price: 0,
        income_account_number: '4000',
        purchases: false,
        purchase_description: '',
        cost: 0,
        expense_account_number: '',
        asset_account: '',
        preferred_vendor: '',
        reorder_point: 0,
        opening_quantity: 0,
        opening_value: 0,
        opening_date: '',
        quantity_on_hand: 0,
        stock_value: 0,
        quantity_on_po: 0,
        default_bin: '',
        low_stock: false,
        taxable: false,
        inactive: false,
        currency: INVOICE_CURRENCY,
        form: '',
        fields: null,
        created: '2026-01-01 00:00:00.000Z',
        updated: '2026-01-01 00:00:00.000Z',
    },
] satisfies ProductFixtureRecord[]

// The users the read view names in "Posted by" and "Voided by".
export const INVOICE_USER_IDS = { ana: 'userinvanaruiz1', omar: 'userinvomarbell' } as const
export const INVOICE_USER_NAMES: Record<string, string> = {
    [INVOICE_USER_IDS.ana]: 'Ana Ruiz',
    [INVOICE_USER_IDS.omar]: 'Omar Bell',
}

export const INVOICE_IDS = {
    // Draft with every line kind; long customer name; Denver combined.
    draft: 'invcdraftstjud1',
    // Posted 1004 with every line kind (the same lines as the draft).
    posted: 'invc1004every01',
    // Posted 1001 with no tax chosen: no tax line.
    noTax: 'invc1001notax01',
    // Void 1002, replaced by its correction (same number).
    voided: 'invc1002void001',
    correction: 'invc1002fix0001',
    // Posted 1003 of a tax-exempt customer: every line not taxable, tax $0.00.
    exempt: 'invc1003exempt1',
} as const

const IDS = INVOICE_IDS

// The tokens of the invoices (`books_invoices.public_token`, email-share spec §4.3), by
// their INVOICE_IDS key, and of the long invoice of the email-share reference. A draft has
// one too: the server sets it when the invoice is created. email-share-fixture.ts
// re-exports this list; it lives here because that fixture reads INVOICES.
export const INVOICE_TOKENS = {
    draft: fixtureToken('invoicedraft'),
    posted: fixtureToken('invoice1004'),
    noTax: fixtureToken('invoice1001'),
    voided: fixtureToken('invoice1002void'),
    correction: fixtureToken('invoice1002'),
    exempt: fixtureToken('invoice1003'),
    long: fixtureToken('invoice1009long'),
} as const satisfies Record<keyof typeof INVOICE_IDS | 'long', string>

// Aspen Ridge Dental: a customer-form fixture row with no CUSTOMER_IDS key.
const ASPEN_RIDGE = 'cust_aspen_0001'

function invoice(
    seed: Pick<BooksInvoices, 'id' | 'customer' | 'status' | 'date' | 'due_date' | 'public_token'> &
        Partial<BooksInvoices>
): BooksInvoices {
    const customer = CUSTOMERS.find(row => row.id === seed.customer)
    if (!customer) throw new Error(`invoice fixture: ${seed.id} names an unknown customer`)
    return {
        book: FIXTURE_BOOK_ID,
        number: '',
        sequence: 0,
        terms: '',
        bill_to: customer.billing_address,
        email: customer.email,
        tax_rate: '',
        message: '',
        memo: '',
        subtotal: 0,
        tax_total: 0,
        total: 0,
        // What posting writes: a posted invoice is open for its total until a payment
        // applies to it; a draft or a void one has no balance.
        balance: seed.status === 'posted' ? (seed.total ?? 0) : 0,
        written_off: 0,
        revision: 1,
        currency: INVOICE_CURRENCY,
        entry: '',
        replaces: '',
        replaced_by: '',
        estimate: '',
        posted_by: '',
        posted_at: '',
        voided_by: '',
        voided_at: '',
        form: '',
        fields: null,
        sort_key: '',
        created: STAMP,
        updated: STAMP,
        ...seed,
    }
}

const THANKS =
    'Thank you for your business. Please pay by bank transfer or check to Fern & Ledger Bookkeeping, and put the invoice number on the payment.'

export const INVOICES = [
    invoice({
        id: IDS.draft,
        public_token: INVOICE_TOKENS.draft,
        customer: CUSTOMER_IDS.stJude,
        status: 'draft',
        date: INVOICE_TODAY,
        due_date: '2026-12-04',
        terms: 'net_30',
        tax_rate: TAX_IDS.denverCombined,
        message: THANKS,
        memo: 'Annex network refresh, October visit',
        subtotal: 206_970,
        tax_total: 4_207,
        total: 211_177,
    }),
    invoice({
        id: IDS.posted,
        public_token: INVOICE_TOKENS.posted,
        customer: CUSTOMER_IDS.harborview,
        status: 'posted',
        number: '1004',
        sequence: 1004,
        date: '2026-10-21',
        due_date: '2026-11-20',
        terms: 'net_30',
        tax_rate: TAX_IDS.denverCombined,
        message: THANKS,
        memo: 'October catch-up and Wi-Fi refresh',
        subtotal: 206_970,
        tax_total: 4_207,
        total: 211_177,
        entry: 'jeinvoice100401',
        posted_by: INVOICE_USER_IDS.ana,
        posted_at: '2026-10-21 21:14:00.000Z',
    }),
    invoice({
        id: IDS.noTax,
        public_token: INVOICE_TOKENS.noTax,
        customer: CUSTOMER_IDS.alvarez,
        status: 'posted',
        number: '1001',
        sequence: 1001,
        date: '2026-10-06',
        due_date: '2026-10-06',
        terms: 'due_on_receipt',
        memo: 'Year-end return',
        subtotal: 125_000,
        total: 125_000,
        entry: 'jeinvoice100101',
        posted_by: INVOICE_USER_IDS.ana,
        posted_at: '2026-10-06 16:02:00.000Z',
    }),
    invoice({
        id: IDS.voided,
        public_token: INVOICE_TOKENS.voided,
        customer: ASPEN_RIDGE,
        status: 'void',
        number: '1002',
        sequence: 1002,
        date: '2026-10-09',
        due_date: '2026-10-09',
        terms: 'due_on_receipt',
        tax_rate: TAX_IDS.denverCombined,
        subtotal: 55_200,
        tax_total: 889,
        total: 56_089,
        entry: 'jeinvoice100201',
        replaced_by: IDS.correction,
        posted_by: INVOICE_USER_IDS.ana,
        posted_at: '2026-10-09 15:40:00.000Z',
        voided_by: INVOICE_USER_IDS.omar,
        voided_at: '2026-10-12 10:05:00.000Z',
    }),
    invoice({
        id: IDS.correction,
        public_token: INVOICE_TOKENS.correction,
        customer: ASPEN_RIDGE,
        status: 'posted',
        number: '1002',
        sequence: 1002,
        date: '2026-10-09',
        due_date: '2026-10-09',
        terms: 'due_on_receipt',
        tax_rate: TAX_IDS.denverCombined,
        subtotal: 73_600,
        tax_total: 1_184,
        total: 74_784,
        entry: 'jeinvoice100202',
        replaces: IDS.voided,
        posted_by: INVOICE_USER_IDS.omar,
        posted_at: '2026-10-12 10:05:00.000Z',
    }),
    invoice({
        id: IDS.exempt,
        public_token: INVOICE_TOKENS.exempt,
        customer: CUSTOMER_IDS.northwind,
        status: 'posted',
        number: '1003',
        sequence: 1003,
        date: '2026-10-14',
        due_date: '2026-11-13',
        terms: 'net_30',
        tax_rate: TAX_IDS.denverCombined,
        message: 'Resale certificate CO-98-01234-0000 on file.',
        subtotal: 134_400,
        total: 134_400,
        entry: 'jeinvoice100301',
        posted_by: INVOICE_USER_IDS.ana,
        posted_at: '2026-10-14 18:30:00.000Z',
    }),
] satisfies BooksInvoices[]

// The invoices the seed posts, in this order, each with Denver combined (spec §4.6).
// Posting numbers them 1001, 1002, 1003 in the seeded book, not the fixture's numbers.
export const INVOICE_SEED_IDS = [INVOICE_IDS.noTax, INVOICE_IDS.exempt, INVOICE_IDS.posted] as const

type LineSeed = Pick<BooksInvoiceLines, 'kind'> & Partial<BooksInvoiceLines>

function lines(invoiceId: string, tag: string, seeds: LineSeed[]): BooksInvoiceLines[] {
    return seeds.map((seed, position) => ({
        id: `invl${tag}${String(position).padStart(2, '0')}`.padEnd(15, '0'),
        book: FIXTURE_BOOK_ID,
        invoice: invoiceId,
        product: '',
        description: '',
        quantity: 0,
        rate: 0,
        percent_ppm: 0,
        amount: 0,
        taxable: false,
        created: STAMP,
        updated: STAMP,
        ...seed,
        position,
    }))
}

const LONG_VISIT =
    'A technician visits, finds the fault and fixes it or leaves a written plan. Travel inside the Portland metro area is included; parts are billed separately at cost plus ten percent, and time past the first two hours is billed in fifteen-minute steps.'

// Every line kind: three items (two taxable), a subtotal, a -10% discount on it, a
// description line and an item with a long name and description. Taxable total 48 300:
// Colorado state 1 401 + RTD transit 483 + Denver city 2 323 = 4 207.
function everyKind(invoiceId: string, tag: string) {
    return lines(invoiceId, tag, [
        {
            kind: 'item',
            product: 'prodbookkeep001',
            description: 'Reconcile one month of bank and card activity and categorize every line.',
            quantity: 3,
            rate: 45_000,
            amount: 135_000,
        },
        {
            kind: 'item',
            product: PRODUCT_IDS.accessPoint,
            description: 'Wi-Fi 6E ceiling-mount access point, installed and configured.',
            quantity: 2,
            rate: 18_900,
            amount: 37_800,
            taxable: true,
        },
        {
            kind: 'item',
            product: PRODUCT_IDS.patchCable,
            description: 'Cat6 patch cable, 10 ft',
            quantity: 12,
            rate: 875,
            amount: 10_500,
            taxable: true,
        },
        { kind: 'subtotal', amount: 183_300 },
        {
            kind: 'percent',
            product: DISCOUNT_PRODUCT_ID,
            description: 'Returning-client discount',
            percent_ppm: -100_000,
            amount: -18_330,
        },
        {
            kind: 'description',
            description:
                'Work done at the annex office, October 6 to 17. Parts are billed at cost plus ten percent.',
        },
        {
            kind: 'item',
            product: PRODUCT_IDS.networkVisit,
            description: LONG_VISIT,
            quantity: 1.5,
            rate: 28_000,
            amount: 42_000,
        },
    ])
}

export const INVOICE_LINES = [
    ...everyKind(IDS.draft, 'drft'),
    ...everyKind(IDS.posted, '1004'),
    ...lines(IDS.noTax, '1001', [
        {
            kind: 'item',
            product: PRODUCT_IDS.taxPrep,
            description: 'Federal and state return for a small business, with one round of review.',
            quantity: 1,
            rate: 125_000,
            amount: 125_000,
        },
        {
            kind: 'item',
            product: PRODUCT_IDS.consultation,
            description: 'A free first hour to scope the work.',
            quantity: 1,
            rate: 0,
            amount: 0,
        },
    ]),
    // Taxable 10 200: 296 + 102 + 491 = 889.
    ...lines(IDS.voided, '1002', [
        {
            kind: 'item',
            product: 'prodwsimaging01',
            quantity: 3,
            rate: 15_000,
            amount: 45_000,
        },
        {
            kind: 'item',
            product: 'prodsurge8out01',
            quantity: 3,
            rate: 3_400,
            amount: 10_200,
            taxable: true,
        },
    ]),
    // Taxable 13 600: 394 + 136 + 654 = 1 184.
    ...lines(IDS.correction, 'fix2', [
        {
            kind: 'item',
            product: 'prodwsimaging01',
            quantity: 4,
            rate: 15_000,
            amount: 60_000,
        },
        {
            kind: 'item',
            product: 'prodsurge8out01',
            quantity: 4,
            rate: 3_400,
            amount: 13_600,
            taxable: true,
        },
    ]),
    // A tax-exempt customer: every line starts not taxable.
    ...lines(IDS.exempt, '1003', [
        {
            kind: 'item',
            product: PRODUCT_IDS.accessPoint,
            description: 'Wi-Fi 6E ceiling-mount access point, for resale.',
            quantity: 6,
            rate: 18_900,
            amount: 113_400,
        },
        {
            kind: 'item',
            product: PRODUCT_IDS.patchCable,
            quantity: 24,
            rate: 875,
            amount: 21_000,
        },
    ]),
] satisfies BooksInvoiceLines[]

const DENVER_COMPONENTS = [
    { component: TAX_IDS.state, agency: TAX_IDS.colorado, rate_ppm: 29_000 },
    { component: TAX_IDS.rtd, agency: TAX_IDS.colorado, rate_ppm: 10_000 },
    { component: TAX_IDS.denverCity, agency: TAX_IDS.denver, rate_ppm: 48_100 },
] as const

function denverTaxLines(
    invoiceId: string,
    tag: string,
    taxable: number,
    amounts: readonly [number, number, number]
): BooksInvoiceTaxLines[] {
    const invoice = INVOICES.find(row => row.id === invoiceId)
    if (!invoice) throw new Error(`invoice fixture: tax lines name an unknown invoice ${invoiceId}`)
    return DENVER_COMPONENTS.map((part, position) => ({
        id: `invt${tag}${position}`.padEnd(15, '0'),
        book: FIXTURE_BOOK_ID,
        invoice: invoiceId,
        rate: TAX_IDS.denverCombined,
        ...part,
        gross_amount: invoice.subtotal,
        taxable_amount: taxable,
        currency: invoice.currency,
        amount: amounts[position],
        position,
        date: invoice.date,
        created: STAMP,
        updated: STAMP,
    }))
}

// The posting snapshot of each posted or void invoice with a tax rate. 1001 has none.
export const INVOICE_TAX_LINES = [
    ...denverTaxLines(IDS.posted, '1004', 48_300, [1_401, 483, 2_323]),
    ...denverTaxLines(IDS.voided, '1002', 10_200, [296, 102, 491]),
    ...denverTaxLines(IDS.correction, 'fix2', 13_600, [394, 136, 654]),
    ...denverTaxLines(IDS.exempt, '1003', 0, [0, 0, 0]),
] satisfies BooksInvoiceTaxLines[]

// A fixture that names a missing product or tax rate is a fixture bug, not data.
const KNOWN_PRODUCTS = new Set([...PRODUCTS, ...INVOICE_PRODUCTS].map(row => row.id))
for (const line of INVOICE_LINES) {
    if (line.product !== '' && !KNOWN_PRODUCTS.has(line.product)) {
        throw new Error(`invoice fixture: line ${line.id} names an unknown product`)
    }
}
for (const row of INVOICES) {
    if (row.tax_rate !== '' && !TAX_RATE_ROWS.some(rate => rate.id === row.tax_rate)) {
        throw new Error(`invoice fixture: ${row.id} names an unknown tax rate`)
    }
}

// What the reference shows for the read view's stamps and the server's refusals.
export const INVOICE_REFUSALS = {
    closeDate:
        'The books are closed through 2026-06-30. Ask a Books admin for a close-date override to post on 2026-06-12.',
    inactiveProduct:
        'Line 2: Wireless access point is inactive. Choose an active product or service.',
    inactiveCustomer: 'Old Mill Bakery is inactive. Choose an active customer.',
} as const

export const NO_INVOICES: BooksInvoices[] = []
