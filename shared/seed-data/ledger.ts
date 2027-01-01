// The chart and the posted entries of the second seeded book. Nothing posts yet, so the seed writes the lines and their
// sums itself. The specs of the chart read the names here

interface SeededAccount {
    key: string
    name: string
    number: string
    type: string
    detail_type: string
    parent?: string
    inactive?: boolean
}

export const SEEDED_ACCOUNTS: readonly SeededAccount[] = [
    {
        key: 'checking',
        name: 'Business Checking',
        number: '1000',
        type: 'bank',
        detail_type: 'checking',
    },
    {
        key: 'savings',
        name: 'Business Savings',
        number: '1010',
        type: 'bank',
        detail_type: 'savings',
    },
    {
        key: 'petty',
        name: 'Old Petty Cash',
        number: '1005',
        type: 'bank',
        detail_type: 'cash_on_hand',
        inactive: true,
    },
    {
        key: 'equity',
        name: "Owner's Equity",
        number: '3000',
        type: 'equity',
        detail_type: 'owners_equity',
    },
    {
        key: 'income',
        name: 'Consulting Income',
        number: '4000',
        type: 'income',
        detail_type: 'service_income',
    },
    { key: 'rent', name: 'Rent', number: '6100', type: 'expense', detail_type: 'rent_lease' },
    {
        key: 'software',
        name: 'Software Subscriptions',
        number: '6300',
        type: 'expense',
        detail_type: 'dues_subscriptions',
    },
    {
        key: 'design',
        name: 'Design Tools',
        number: '6310',
        type: 'expense',
        detail_type: 'dues_subscriptions',
        parent: 'software',
    },
]

const line = (account: string, debit: number, credit: number) => ({ account, debit, credit })

interface SeededEntry {
    key: string
    date: string
    /** A journal entry with none */
    doc_type?: 'transfer'
    memo?: string
    lines: readonly ReturnType<typeof line>[]
}

export const SEEDED_ENTRIES: readonly SeededEntry[] = [
    {
        key: 'capital',
        date: '2026-03-05',
        lines: [line('checking', 250_000, 0), line('equity', 0, 250_000)],
    },
    {
        key: 'rent',
        date: '2026-04-01',
        lines: [line('rent', 120_000, 0), line('checking', 0, 120_000)],
    },
    {
        key: 'design',
        date: '2026-04-02',
        lines: [line('design', 4_500, 0), line('checking', 0, 4_500)],
    },
    // Line 1 is the account that the money leaves
    {
        key: 'transfer',
        date: '2026-04-03',
        doc_type: 'transfer',
        memo: 'Seed transfer to savings',
        lines: [line('checking', 0, 25_000), line('savings', 25_000, 0)],
    },
]

interface Sum {
    debit_total: number
    credit_total: number
}

/** One row for each account and month, and one for each account: what a post of these entries would leave. */
export function seededSums() {
    const months = new Map<string, { account: string; period: string } & Sum>()
    const totals = new Map<string, Sum>()
    for (const { date, lines } of SEEDED_ENTRIES) {
        const period = date.slice(0, 7)
        for (const { account, debit, credit } of lines) {
            const month = months.get(`${account} ${period}`) ?? {
                account,
                period,
                debit_total: 0,
                credit_total: 0,
            }
            month.debit_total += debit
            month.credit_total += credit
            months.set(`${account} ${period}`, month)
            const total = totals.get(account) ?? { debit_total: 0, credit_total: 0 }
            total.debit_total += debit
            total.credit_total += credit
            totals.set(account, total)
        }
    }
    return { months: [...months.values()], totals }
}
