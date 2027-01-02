// The numbers of the Balance Sheet, on a book with posted entries in two fiscal years, and totals above 2^53

import { MAX_LINE_AMOUNT } from '@tinycld/books/shared/money'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import type { LineOf } from '../../tests/ledger-world'
import { type ReportBook, startReportBook } from '../../tests/report-book'
import { balanceSheet } from './balance-sheet'

let world: ReportBook
const banks: string[] = []
let capital = ''

const both = (debit: string, credit: string, cents: number): LineOf[] => [
    [debit, cents, 0],
    [credit, 0, cents],
]

beforeAll(async () => {
    world = await startReportBook()
    const { named, post, ledger } = world
    const bank = await named('bank', 'Bank')
    const sales = await named('income', 'Sales')
    const rent = await named('expense', 'Rent')
    capital = await named('equity', 'Capital')
    banks.push(bank)
    await post('2029-03-10', both(bank, sales, 1000))
    await post('2030-04-10', both(bank, sales, 500))
    await post('2030-05-05', both(rent, bank, 200), 'May rent')
    await post('2030-05-10', both(bank, capital, 300))
    const [retained] = ledger.raw<{ id: string }>(
        "SELECT id FROM books_accounts WHERE book = ? AND detail_type = 'retained_earnings'",
        world.main
    )
    await post('2030-05-12', both(bank, retained?.id ?? '', 50))
    // After the day a year before, and before the day 11 months before
    await post('2029-06-01', both(bank, sales, 40))
    // In the month of the day, after it
    await post('2030-05-25', both(bank, sales, 7))
    for (const date of ['2029-05-10', '2030-05-10']) {
        const draft = await ledger.draft(both(bank, sales, 9999), { date })
        // No write path gives the line of a draft a date, and `posted` is the second guard
        ledger.raw('UPDATE books_journal_lines SET date = ? WHERE entry = ?', date, draft.id)
    }
})

afterAll(async () => {
    await world?.ledger.stop()
})

const run = (who: 'reader' = 'reader') =>
    world.calls.run(who, world.main, balanceSheet.spec as object)

/** "Current, Prior year" of each row with figures, by its label. */
async function figures() {
    const answer = await run()
    expect(answer.status, answer.text.slice(0, 1000)).toBe(200)
    return Object.fromEntries(
        (answer.body.rows ?? [])
            .filter(({ kind }) => kind !== 'group' && kind !== 'detail' && kind !== 'opening')
            .map(({ label, cells }) => [label ?? '', [cells.current, cells.prior]])
    )
}

describe('the Balance Sheet of today', () => {
    test('balances, with retained earnings and net income, beside the year before', async () => {
        const found = await figures()
        expect(found['Total Assets']).toEqual([1690, 1000])
        // The profit of the years before, and the line on the account itself
        expect(found['Retained earnings']).toEqual([1090, 0])
        expect(found['Net income']).toEqual([300, 1000])
        expect(found['Total liabilities and equity']).toEqual([1690, 1000])
    })
})

// A line is at most 10^15, and the total of ten accounts passes 2^53. A report must not round it
describe('a total above 2^53', () => {
    test('is exact, or the run is refused', async () => {
        const { named, post } = world
        for (let at = 0; at < 10; at++) {
            const bank = await named('bank', `Large ${at}`)
            const equity = await named('equity', `Large capital ${at}`)
            await post('2030-05-10', both(bank, equity, MAX_LINE_AMOUNT))
        }
        await post('2030-05-10', both(banks[0] ?? '', capital, 1))
        const answer = await run()
        // Odd, so that a number of 64 bits cannot hold it
        const exact = (10n * BigInt(MAX_LINE_AMOUNT) + 1691n).toString()
        process.stdout.write(
            `total above 2^53: status ${answer.status}, exact ${answer.text.includes(exact)}\n`
        )
        if (answer.status === 200) {
            const totals = [...answer.text.matchAll(/"current":\s*"?(\d{17,})/g)].map(m => m[1])
            expect(totals.length, answer.text.slice(0, 3000)).toBeGreaterThan(0)
            expect(totals).toContain(exact)
        } else {
            expect(answer.status).toBe(422)
            expect(answer.text).toContain('too large to total')
        }
    })
})
