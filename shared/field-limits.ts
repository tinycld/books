import { isDay } from './days'

interface Broken {
    field: string
    message: string
}

type Check = (value: unknown) => string | null

/** The most lines of one journal entry. */
export const MAX_ENTRY_LINES = 1000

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

const LIMITS = {
    books: { name: text(120) },
    settings: {
        close_date: value => (isDay(String(value)) ? null : 'Enter a date.'),
        fiscal_year_start_month: whole(1, 12, 'Choose a month.'),
        threshold_1099: whole(0, Number.MAX_SAFE_INTEGER, 'Enter an amount of zero or more.'),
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
    journal_entries: { memo: text(4000) },
    journal_lines: { memo: text(1000) },
    accounts: {
        name: text(200),
        number: value =>
            /^[0-9A-Za-z.-]{0,20}$/.test(String(value))
                ? null
                : 'Use at most 20 letters, digits, dots and dashes.',
        description: text(1000),
    },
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
