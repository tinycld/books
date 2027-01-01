// The month rows and the totals of the accounts, which a post writes with set SQL

import type { Row } from '@ferrobase/client'
import { untilPasses } from '@tinycld/core/server-test-helpers'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { expectBalanced, type Ledger, type LineOf, startLedger } from '../tests/ledger-world'

const BALANCES = 'books/account_balances'

let ledger: Ledger

beforeAll(async () => {
    ledger = await startLedger()
})

afterAll(async () => {
    await ledger?.stop()
})

const monthsOf = (account: string) =>
    ledger
        .raw<{ period: string; month_start: string; debit_total: number; credit_total: number }>(
            `SELECT period, month_start, debit_total, credit_total FROM books_account_balances
             WHERE account = ? ORDER BY period`,
            account
        )
        .map(row => ({ ...row }))

const totalsOf = (account: string) =>
    ledger
        .raw<{ book: string; debit_total: number; credit_total: number }>(
            'SELECT book, debit_total, credit_total FROM books_account_totals WHERE account = ?',
            account
        )
        .map(row => ({ ...row }))

const postPair = async (debit: string, credit: string, amount: number, date: string) =>
    ledger.post(
        await ledger.draft(
            [
                [debit, amount, 0],
                [credit, 0, amount],
            ],
            { date }
        )
    )

// The ids of the new rows come from SQL. A client must take them as it takes each other id
test('a raw insert with ids from SQL reaches a subscriber', async () => {
    const accounts = [
        await ledger.account('bank'),
        await ledger.account('bank'),
        await ledger.account('bank'),
    ] as const
    const inserted: Row[] = []
    const updated: Row[] = []
    const errors: unknown[] = []
    let isReady = false
    // No other test of this file made a month row yet
    const end = ledger.owner.connection.subscribe(
        BALANCES,
        { where: null },
        {
            onSnapshot: () => {
                isReady = true
            },
            onInsert: row => inserted.push(row as Row),
            onUpdate: row => updated.push(row as Row),
            onDelete: () => {},
            onDelta: () => {},
            onError: error => errors.push(error),
        }
    )
    await untilPasses(() => expect(isReady).toBe(true))

    const post = async () =>
        ledger.post(
            await ledger.draft([
                [accounts[0], 100, 0],
                [accounts[1], 50, 0],
                [accounts[2], 0, 150],
            ])
        )
    await post()
    await untilPasses(() => expect(inserted).toHaveLength(3))
    await post()
    await untilPasses(() => expect(updated).toHaveLength(3))
    end()

    expect(errors).toEqual([])
    for (const row of inserted) expect(row.id).toMatch(/^[0-7][0-9A-HJKMNP-TV-Z]{25}$/)
    expect(new Set(inserted.map(row => row.id)).size).toBe(3)
    expect(updated.map(row => row.debit_total).sort()).toEqual([0, 100, 200])
    expectBalanced(ledger)
})

test('a post adds to one row for each account and month', async () => {
    const [till, sales] = [await ledger.account('bank'), await ledger.account('bank')]
    await postPair(till, sales, 100, '2030-01-05')
    await ledger.post(
        await ledger.draft(
            [
                [till, 10, 0],
                [till, 5, 0],
                [sales, 0, 15],
            ],
            { date: '2030-01-31' }
        )
    )
    await postPair(sales, till, 7, '2030-02-01')

    expect(monthsOf(till)).toEqual([
        { period: '2030-01', month_start: '2030-01-01', debit_total: 115, credit_total: 0 },
        { period: '2030-02', month_start: '2030-02-01', debit_total: 0, credit_total: 7 },
    ])
})

// The chart shows the total, so it counts the months after today too
test('the total of an account is the sum of all its months, also of the next years', async () => {
    const [till, sales] = [await ledger.account('bank'), await ledger.account('bank')]
    const unused = await ledger.account('bank')
    await postPair(till, sales, 100, '2030-01-05')
    await postPair(till, sales, 20, '2031-12-31')
    await postPair(sales, till, 3, '1999-06-15')

    const book = ledger.books.main
    expect(totalsOf(till)).toEqual([{ book, debit_total: 120, credit_total: 3 }])
    expect(totalsOf(sales)).toEqual([{ book, debit_total: 3, credit_total: 120 }])
    expect(totalsOf(unused)).toEqual([])
})

test('after 100 random posts the month rows are the sums of the lines', async () => {
    const accounts: string[] = []
    for (let n = 0; n < 5; n++) accounts.push(await ledger.account('bank'))
    // A linear congruential generator with a fixed seed: the same entries at each run
    let state = 20270101
    const random = (below: number) => {
        state = (state * 48_271) % 2_147_483_647
        return state % below
    }
    const pick = () => accounts[random(accounts.length)] as string

    for (let n = 0; n < 100; n++) {
        const month = String(1 + random(12)).padStart(2, '0')
        const amounts = Array.from({ length: 1 + random(4) }, () => 1 + random(1_000_000))
        const total = amounts.reduce((sum, amount) => sum + amount, 0)
        const lines = amounts.map((amount): LineOf => [pick(), amount, 0])
        const date = `203${random(2)}-${month}-15`
        // Each tenth draft does not balance, and its post adds nothing
        const isRefused = n % 10 === 9
        const draft = await ledger.draft([...lines, [pick(), 0, total + Number(isRefused)]], {
            date,
        })
        const posted = ledger.post(draft)
        if (isRefused) await expect(posted).rejects.toMatchObject({ reason: 'post_balance' })
        else await posted
    }

    expectBalanced(ledger)
})
