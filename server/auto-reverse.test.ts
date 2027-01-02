// The job that posts the reversal of each entry whose auto-reverse day has come, and the check of a close date

import { newId, type Row } from '@ferrobase/client'
import { rows, update } from '@tinycld/core/server-test-helpers'
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'vitest'
import {
    ENTRIES,
    expectCleanBooks,
    type Ledger,
    type LineOf,
    startLedger,
} from '../tests/ledger-world'

const SETTINGS = 'books/settings'
const LARGEST = 9_007_199_254_740_991
// The days of the entries are past, so each is due at once
const DATE = '2025-05-31'
const REVERSE_ON = '2025-06-01'

let ledger: Ledger
let cash = ''
let rent = ''
let mainSettings = ''

beforeAll(async () => {
    // With no hold, the hourly run can come between a post and the read of a test
    ledger = await startLedger({ 'test.cron': 'held' })
    cash = await ledger.account('bank')
    rent = await ledger.account('expense')
    const found = await rows(ledger.owner, SETTINGS)
    mainSettings = String(found.find(row => row.book === ledger.books.main)?.id)
})

afterEach(() => expectCleanBooks(ledger))

afterAll(async () => {
    await ledger?.stop()
})

async function run() {
    await ledger.server.cron.run('books', 'books.auto-reverse')
    // The few entries of this file are one job: no run ends early and makes a next one
    await ledger.server.jobs.idle()
}

const lines = (): LineOf[] => [
    [rent, 2000, 0],
    [cash, 0, 2000],
]

async function accrual(set: Row = {}, of = lines(), book = ledger.books.main) {
    const draft = await ledger.draft(of, { date: DATE, auto_reverse_on: REVERSE_ON, ...set }, book)
    return { ...draft, ...(await ledger.post(draft)) }
}

const reversalsOf = (id: string) =>
    ledger
        .raw(
            `SELECT id, origin, status, date, number, memo, posted_by, created_by
             FROM books_journal_entries WHERE reverses = ? ORDER BY id`,
            id
        )
        .map(row => ({ ...row }))

const logOf = async (id: string) =>
    (await rows(ledger.owner, 'core/audit_logs')).filter(row => row.resource_id === id)

const voidEntry = (id: string) =>
    ledger.owner.connection.call('books.voidEntry', { id }) as Promise<{ reversal: string }>

const setClose = (close_date: string) =>
    update(ledger.owner, SETTINGS, mainSettings, { close_date })

describe('the automatic reversal', () => {
    test('posts one time on its day, also when the job runs two times', async () => {
        const later = await accrual({ auto_reverse_on: '2031-06-01' })
        const entry = await accrual()
        await run()
        await run()
        expect(reversalsOf(entry.id)).toEqual([
            {
                id: expect.any(String),
                origin: 'auto_reversal',
                status: 'posted',
                date: REVERSE_ON,
                number: expect.any(String),
                memo: `Automatic reversal of ${entry.number}`,
                posted_by: null,
                created_by: null,
            },
        ])
        expect(reversalsOf(later.id)).toEqual([])
    })

    test('writes one entry of the log, with no person', async () => {
        const entry = await accrual()
        await run()
        const [reversal] = reversalsOf(entry.id)
        expect(await logOf(String(reversal?.id))).toMatchObject([
            {
                verb: 'created',
                actor: null,
                metadata: {
                    book: ledger.books.main,
                    origin: 'auto_reversal',
                    reverses: entry.id,
                    reverses_label: `Journal entry ${entry.number}`,
                    auto_reverse_on: REVERSE_ON,
                },
            },
        ])
    })

    test('passes over an account that is inactive now', async () => {
        const retired = await ledger.account('expense')
        const entry = await accrual({}, [
            [retired, 100, 0],
            [cash, 0, 100],
        ])
        await ledger.server.records.update('books/accounts', retired, { inactive: true })
        await run()
        expect(reversalsOf(entry.id)).toHaveLength(1)
    })

    // The job has no person, so the access of the person who posted does not matter
    test('posts for an entry of a person who lost the access', async () => {
        const leaver = await ledger.person('leaver')
        const draft = await ledger.draft(lines(), { date: DATE, auto_reverse_on: REVERSE_ON })
        await ledger.post(draft, leaver)
        await ledger.server.records.update('users', leaver.id, { role: 'guest' })
        await run()
        expect(reversalsOf(draft.id)).toHaveLength(1)
    })

    test('of an archived book waits, and posts when the book comes back', async () => {
        const book = ledger.books.second
        const entry = await accrual(
            {},
            [
                [await ledger.account('bank', {}, book), 100, 0],
                [await ledger.account('bank', {}, book), 0, 100],
            ],
            book
        )
        const archive = (archived: boolean) =>
            ledger.server.records.update('books/books', book, { archived })
        await archive(true)
        await run()
        expect(reversalsOf(entry.id)).toEqual([])
        await archive(false)
        await run()
        expect(reversalsOf(entry.id)).toMatchObject([{ date: REVERSE_ON }])
    })

    test('is not made for a voided, a corrected or a reversed entry, also after its void', async () => {
        const voided = await accrual()
        await voidEntry(voided.id)
        const corrected = await accrual()
        const draft = await ledger.draft(lines(), { date: DATE, replaces: corrected.id })
        await ledger.post(draft)
        const byHand = await accrual()
        await ledger.owner.connection.call('books.reverseEntry', {
            id: byHand.id,
            newId: newId(),
            date: DATE,
        })
        const reverted = await accrual()
        await run()
        const [auto] = reversalsOf(reverted.id)
        await voidEntry(String(auto?.id))
        const count = () => ledger.raw('SELECT id FROM books_journal_entries').length
        const before = count()

        await run()

        expect(count()).toBe(before)
        // None of them holds the close date back
        await setClose('2025-06-30')
        await setClose('')
    })

    // The state of a job that the server stopped after some of its transactions: the rest is still due
    test('of a refused entry leaves no trace, and the others post', async () => {
        const full = await ledger.account('bank', { name: 'Full sweep' })
        const failing = await accrual({}, [
            [rent, 100, 0],
            [full, 0, 100],
        ])
        const fine = await accrual({ date: '2025-06-30', auto_reverse_on: '2025-07-01' })
        const limit = (total: number) =>
            ledger.raw(
                `UPDATE books_account_balances SET debit_total = ? WHERE account = ? AND period = '2025-06'`,
                total,
                full
            )
        // The month of the reversal of the first one has no room for its debit
        const id = newId()
        ledger.raw(
            `INSERT INTO books_account_balances
                 (id, book, account, period, month_start, debit_total, credit_total, currency)
             VALUES (?, ?, ?, '2025-06', '2025-06-01', ?, 0, 'USD')`,
            id,
            ledger.books.main,
            full,
            LARGEST - 50
        )
        const next = () =>
            ledger.raw(
                `SELECT next_number FROM books_doc_sequences WHERE book = ? AND doc_type = 'journal'`,
                ledger.books.main
            )[0]?.next_number
        const numbers = Number(next())

        await run()

        expect(reversalsOf(failing.id)).toEqual([])
        expect(reversalsOf(fine.id)).toMatchObject([{ date: '2025-07-01' }])
        expect(Number(next())).toBe(numbers + 1)
        ledger.raw('DELETE FROM books_account_balances WHERE id = ?', id)
        limit(0)
        await run()
        expect(reversalsOf(failing.id)).toHaveLength(1)
    })
})

describe('a close date', () => {
    const pending = (number: string, close: string) => ({
        code: 'rejected',
        reason: 'close_pending_reversal',
        field: 'close_date',
        message: `Journal entry ${number} reverses automatically on ${REVERSE_ON} and has not been reversed yet. Reverse or void it before closing through ${close}.`,
    })

    test('over a reversal that waits is refused', async () => {
        const entry = await accrual()
        await expect(setClose('2025-06-30')).rejects.toMatchObject(
            pending(entry.number, '2025-06-30')
        )
        await expect(setClose(REVERSE_ON)).rejects.toMatchObject(pending(entry.number, REVERSE_ON))
        // A day before the reversal is no problem, and neither is another setting
        await setClose(DATE)
        await update(ledger.owner, SETTINGS, mainSettings, { close_date: DATE })
        await setClose('')
        await run()
        await setClose('2025-06-30')
        await setClose('')
    })

    test('that is set before the run keeps the entry due', async () => {
        const entry = await accrual()
        // The check of a write refuses this state, so a fixture writes it
        ledger.raw(
            'UPDATE books_settings SET close_date = ? WHERE id = ?',
            '2025-06-30',
            mainSettings
        )
        await run()
        expect(reversalsOf(entry.id)).toEqual([])
        expect(await ledger.server.records.get(ENTRIES, entry.id)).toMatchObject({
            status: 'posted',
        })
        ledger.raw('UPDATE books_settings SET close_date = ? WHERE id = ?', '', mainSettings)
        await run()
        expect(reversalsOf(entry.id)).toHaveLength(1)
    })
})
