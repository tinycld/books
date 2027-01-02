import { isDay } from './days'
import { ITEM_QUANTITY } from './product-messages'

interface Broken {
    field: string
    message: string
}

type Check = (value: unknown) => string | null

/** The most lines of one journal entry. */
export const MAX_ENTRY_LINES = 1000

/** The longest memo of an entry and of a line, in characters. */
export const ENTRY_MEMO_MAX = 4000
export const LINE_MEMO_MAX = 1000

/** The largest quantity of stock, and of an item of a bundle. */
const MAX_QUANTITY = 1_000_000

// The limits of the old app. The schema of Ferrobase cannot state them
const text =
    (max: number, min = 0): Check =>
    value => {
        const length = [...String(value)].length
        if (length > max) return `Use at most ${max} characters.`
        return length < min ? `Use at least ${min} characters.` : null
    }

const whole =
    (min: number, max: number, message: string): Check =>
    value =>
        Number(value) >= min && Number(value) <= max ? null : message

const day: Check = value => (isDay(String(value)) ? null : 'Enter a date.')
const cents = whole(0, Number.MAX_SAFE_INTEGER, 'Enter an amount of zero or more.')
const stock = whole(0, MAX_QUANTITY, 'Enter a quantity from 0 to 1,000,000.')
const position = whole(0, Number.MAX_SAFE_INTEGER, 'Enter a position of zero or more.')

// Above 0 with at most 2 decimals. The round trip through hundredths gives the same number only for such a value
const itemQuantity: Check = value => {
    const quantity = Number(value)
    const inRange = quantity > 0 && quantity <= MAX_QUANTITY
    return inRange && Math.round(quantity * 100) / 100 === quantity ? null : ITEM_QUANTITY
}

/** The texts of a customer and of a vendor. The party hooks check `code` and `tax_id`, which they normalize first. */
const party = {
    display_name: text(200),
    company: text(200),
    first_name: text(100),
    last_name: text(100),
    phone: text(40),
    mobile: text(40),
    notes: text(5000),
    email: text(254),
    website: text(2000),
}

const LIMITS = {
    books: { name: text(120) },
    settings: {
        close_date: day,
        fiscal_year_start_month: whole(1, 12, 'Choose a month.'),
        threshold_1099: cents,
        business_name: text(200),
        tax_id: text(20),
        address: text(500),
        phone: text(40),
        email: text(200),
        website: text(200),
        default_customer_message: text(4000),
    },
    doc_sequences: {
        prefix: value =>
            /^[A-Za-z0-9-]{0,10}$/.test(String(value))
                ? null
                : 'Use at most 10 letters, digits and hyphens.',
        next_number: whole(1, 999_999_999, 'Enter a number from 1 to 999999999.'),
    },
    close_overrides: { reason: text(500, 3) },
    journal_entries: { memo: text(ENTRY_MEMO_MAX) },
    journal_lines: { memo: text(LINE_MEMO_MAX) },
    accounts: {
        name: text(200),
        number: value =>
            /^[0-9A-Za-z.-]{0,20}$/.test(String(value))
                ? null
                : 'Use at most 20 letters, digits, dots and dashes.',
        description: text(1000),
    },
    customers: { ...party, exemption_number: text(100) },
    vendors: { ...party, account_number: text(100), legal_name: text(200) },
    party_contacts: { name: text(200), role: text(100), phone: text(40), email: text(254) },
    products: {
        name: text(200),
        vendor_part_no: text(100),
        sales_description: text(4000),
        purchase_description: text(4000),
        price: cents,
        cost: cents,
        opening_value: cents,
        reorder_point: stock,
        opening_quantity: stock,
        opening_date: day,
    },
    bundle_items: {
        quantity: itemQuantity,
        position,
    },
    tax_agencies: { name: text(200) },
    tax_rates: {
        name: text(200),
        rate_ppm: whole(0, 1_000_000, 'Enter a rate from 0% to 100%.'),
    },
    tax_rate_components: { position },
} satisfies Record<string, Record<string, Check>>

/** The first field of the record that breaks its limit. An empty value breaks none. */
export function brokenLimit(
    collection: keyof typeof LIMITS,
    record: Record<string, unknown>
): Broken | null {
    const checks: [string, Check][] = Object.entries(LIMITS[collection])
    for (const [field, check] of checks) {
        const value = record[field]
        if (value === null || value === undefined || value === '') continue
        const message = check(value)
        if (message !== null) return { field, message }
    }
    return null
}
