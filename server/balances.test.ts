// The month rows and the totals of the accounts, which a post writes with set SQL

import { newId, type Row } from '@ferrobase/client'
import { untilPasses } from '@tinycld/core/server-test-helpers'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { expectCleanBooks, type Ledger, type LineOf, startLedger } from '../tests/ledger-world'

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
    await expectCleanBooks(ledger)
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

// Each edge of a month that the month rows can get wrong
const EDGES = [
    // The first day of a year and of a month
    '2030-01-01',
    // The last day of that month: it adds to the same row
    '2030-01-31',
    // The first day of the next month, and the last one of a February with 28 days
    '2030-02-01',
    '2030-02-28',
    // A leap day
    '2032-02-29',
    // The end of a year and the start of the next one
    '2030-12-31',
    '2031-01-01',
] as const

test('after each kind of write, on the edges of months, the month rows are the sums of the lines', async () => {
    const accounts: string[] = []
    for (let n = 0; n < 5; n++) accounts.push(await ledger.account('bank'))
    // A linear congruential generator with a fixed seed: the same entries at each run
    let state = 20270101
    const random = (below: number) => {
        state = (state * 48_271) % 2_147_483_647
        return state % below
    }
    const pick = () => accounts[random(accounts.length)] as string
    const amounts = (count: number) => Array.from({ length: count }, () => 1 + random(1_000_000))
    const sum = (found: number[]) => found.reduce((total, amount) => total + amount, 0)

    const draft = (date: string, set: Row = {}, gap = 0) => {
        const found = amounts(1 + random(4))
        const lines = found.map((amount): LineOf => [pick(), amount, 0])
        return ledger.draft([...lines, [pick(), 0, sum(found) + gap]], { date, ...set })
    }
    const { connection } = ledger.owner
    // The posted entries that nothing reverses: each can be voided, reversed or corrected one time
    const open: string[] = []
    const take = () => open.splice(random(open.length), 1)[0] as string
    const voidEntry = (id: string) => connection.call('books.voidEntry', { id })
    const reverse = (date: string) =>
        connection.call('books.reverseEntry', { id: take(), newId: newId(), date })

    const post = async (date: string) => {
        const made = await draft(date)
        await ledger.post(made)
        open.push(made.id)
    }
    // Two lines of one account in one entry: one month row takes their sum
    const postTwice = async (date: string) => {
        const [first, second] = amounts(2) as [number, number]
        const [on, off] = [accounts[0] as string, accounts[1] as string]
        const made = await ledger.draft(
            [
                [on, first, 0],
                [on, second, 0],
                [off, 0, first + second],
            ],
            { date }
        )
        await ledger.post(made)
        open.push(made.id)
    }
    const correct = async (date: string) => {
        const made = await draft(date, { replaces: take() })
        await ledger.post(made)
        open.push(made.id)
    }
    const transfer = async (date: string) => {
        const amount = 1 + random(1_000_000)
        const made = await ledger.draft(
            [
                [accounts[2] as string, 0, amount],
                [accounts[3] as string, amount, 0],
            ],
            { doc_type: 'transfer', date }
        )
        await ledger.post(made)
        return made.id
    }
    // One line for each account, as an opening entry has
    const opening = async (set: Row = {}) => {
        const found = amounts(accounts.length - 1)
        const lines = found.map((amount, at): LineOf => [accounts[at + 1] as string, amount, 0])
        const made = await ledger.draft([...lines, [accounts[0] as string, 0, sum(found)]], {
            date: '2029-12-31',
            origin: 'opening_balance',
            ...set,
        })
        await ledger.post(made)
        return made.id
    }

    for (const date of EDGES) await post(date)
    await postTwice('2030-01-31')
    await voidEntry(take())
    await voidEntry(take())
    // Into a month that has a row, and into one that has none
    await reverse('2032-02-29')
    await reverse('2032-03-01')
    // The correction takes the amounts out of one month and puts new ones in another one
    await correct('2030-12-31')
    await correct('2031-02-01')
    const unbalanced = ledger.post(await draft('2030-01-31', {}, 1))
    await expect(unbalanced).rejects.toMatchObject({ reason: 'post_balance' })
    await transfer('2030-03-31')
    await voidEntry(await transfer('2030-03-31'))
    // Posted, corrected, voided, and then a new one
    const first = await opening()
    await voidEntry(await opening({ replaces: first }))
    await opening()
    await post('2030-01-01')

    await expectCleanBooks(ledger)
})
