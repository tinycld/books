// What the specs of the register read, in their seed environments: entries of May 2026 in the second book, and for the
// live spec one account with 2,000 lines. The dates are fixed, so a spec sets the clock of its page to `today`

export const REGISTER_ENV = 'test-register'

/**
 * The same rows and the 2,000 lines, for the spec that posts more of them: the specs of one environment share its
 * database
 */
export const REGISTER_LIVE_ENV = 'test-registerlive'

export const REGISTER_TODAY = '2026-05-20T12:00:00'

export const REGISTER_MEMOS = {
    monthStart: 'Register month start',
    sale: 'Register sale',
    split: 'Register split bill',
    voided: 'Register voided sale',
    corrected: 'Register corrected sale',
    draft: 'Register draft',
} as const

export const REGISTER_ACCOUNTS = [
    {
        key: 'draft_only',
        name: 'Draft Only Income',
        number: '4100',
        type: 'income',
        detail_type: 'service_income',
    },
    {
        key: 'bulk',
        name: 'Bulk Register',
        number: '1020',
        type: 'bank',
        detail_type: 'checking',
    },
] as const

interface RegisterLine {
    account: string
    debit: number
    credit: number
}

interface RegisterEntry {
    key: string
    date: string
    memo: string
    lines: readonly RegisterLine[]
    state: 'posted' | 'void' | 'draft'
}

const line = (account: string, debit: number, credit: number) => ({ account, debit, credit })

const sale = (key: string, date: string, memo: string, amount: number) => ({
    key,
    date,
    memo,
    lines: [line('checking', amount, 0), line('income', 0, amount)],
})

export const REGISTER_ENTRIES: readonly RegisterEntry[] = [
    {
        ...sale('month-start', '2026-05-01', REGISTER_MEMOS.monthStart, 2_000),
        state: 'posted',
    },
    { ...sale('register-sale', '2026-05-12', REGISTER_MEMOS.sale, 125_000), state: 'posted' },
    {
        key: 'split',
        date: '2026-05-13',
        memo: REGISTER_MEMOS.split,
        lines: [line('rent', 20_000, 0), line('software', 10_000, 0), line('checking', 0, 30_000)],
        state: 'posted',
    },
    { ...sale('voided', '2026-05-14', REGISTER_MEMOS.voided, 40_000), state: 'void' },
    { ...sale('corrected', '2026-05-15', REGISTER_MEMOS.corrected, 45_000), state: 'posted' },
    {
        key: 'draft-only',
        date: '2026-05-16',
        memo: REGISTER_MEMOS.draft,
        lines: [line('checking', 2_500, 0), line('draft_only', 0, 2_500)],
        state: 'draft',
    },
]

/** One line on the account and one on equity for each entry: a register of 2,000 rows is ten pages of the list. */
export const BULK_LINES = 2000

// Far more lines on one day than a page of the list holds, on the newest day: an end of a page is inside that day in
// each order, and rows with one day are read together
const LINES_OF_LAST_DAY = 300

export function bulkEntry(at: number) {
    const amount = ((at % 9) + 1) * 100
    const day = at < LINES_OF_LAST_DAY ? 10 : (at % 9) + 1
    return { date: `2026-05-${String(day).padStart(2, '0')}`, amount }
}

export const BULK_TOTAL = Array.from(
    { length: BULK_LINES },
    (_, at) => bulkEntry(at).amount
).reduce((sum, amount) => sum + amount, 0)

/** The balance of Business Checking at the end of `REGISTER_TODAY`: the entries of March and April, then those of May. */
export const CHECKING_OPENING = '$1,005.00'
export const CHECKING_ENDING = '$2,425.00'
