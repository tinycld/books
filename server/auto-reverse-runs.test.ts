// The sweep with more due entries than one run takes. A run time of 0 ms, a setting of the package, makes each run
// stop after one entry, so the cursor and the next job do the rest

import { afterAll, beforeAll, expect, test } from 'vitest'
import { expectCleanBooks, type Ledger, type LineOf, startLedger } from '../tests/ledger-world'

const LARGEST = 9_007_199_254_740_991

let ledger: Ledger

beforeAll(async () => {
    // With no hold, the hourly run can come between a post and the read of the test
    ledger = await startLedger({ 'test.cron': 'held', 'pkg.books.jobRunMs': '0' })
})

afterAll(async () => {
    await ledger?.stop()
})

test('goes on in new jobs, past an entry that each run refuses', async () => {
    const [cash, rent, full] = [
        await ledger.account('bank'),
        await ledger.account('expense'),
        await ledger.account('bank'),
    ]
    const accrual = async (lines: LineOf[], auto_reverse_on: string) => {
        const draft = await ledger.draft(lines, { date: '2025-05-31', auto_reverse_on })
        await ledger.post(draft)
        return draft.id
    }
    // The first one of the sweep: the month of its reversal has no room for its debit
    const failing = await accrual(
        [
            [rent, 100, 0],
            [full, 0, 100],
        ],
        '2025-06-01'
    )
    const others: string[] = []
    for (const day of ['2025-06-02', '2025-06-03', '2025-06-04']) {
        others.push(
            await accrual(
                [
                    [rent, 200, 0],
                    [cash, 0, 200],
                ],
                day
            )
        )
    }
    ledger.raw(
        `INSERT INTO books_account_balances
             (id, book, account, period, month_start, debit_total, credit_total, currency)
         VALUES ('01J00000000000000000000000', ?, ?, '2025-06', '2025-06-01', ?, 0, 'USD')`,
        ledger.books.main,
        full,
        LARGEST - 50
    )
    const reversals = (id: string) =>
        ledger.raw('SELECT id FROM books_journal_entries WHERE reverses = ?', id).length

    await ledger.server.cron.run('books', 'books.auto-reverse')
    // Not `idle` or `drain`: they can answer between two jobs of the run, after one job added the next and before that
    // one is claimed. The sweep tries the refused entry first, so these reversals show that it did. A job that still
    // works then is past each entry: it writes nothing
    await expect
        .poll(() => others.map(reversals), { timeout: 60_000, interval: 100 })
        .toEqual([1, 1, 1])
    expect(reversals(failing)).toBe(0)
    ledger.raw(`DELETE FROM books_account_balances WHERE id = '01J00000000000000000000000'`)
    await expectCleanBooks(ledger)
})
