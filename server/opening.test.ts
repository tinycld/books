// The opening balances of a book: one opening entry that is not void, its shape at the post, and the account that takes
// the difference. Each test has a book of its own, because a book has one opening entry

import { newId, type Row } from '@ferrobase/client'
import { type Client, rows, update } from '@tinycld/core/server-test-helpers'
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'vitest'
import {
    ACCOUNTS,
    ENTRIES,
    expectCleanBooks,
    type Ledger,
    LINES,
    type LineOf,
    startLedger,
} from '../tests/ledger-world'
import { entryRow, lineRow } from './test-ledger'

const OPENING = { origin: 'opening_balance' }
const LARGEST = 9_007_199_254_740_991
const LARGEST_LINE = 1_000_000_000_000_000

let ledger: Ledger

beforeAll(async () => {
    ledger = await startLedger()
})

afterEach(() => expectCleanBooks(ledger))

afterAll(async () => {
    await ledger?.stop()
})

const refused = (reason: string, message?: string, field?: string) => ({
    code: 'rejected',
    reason,
    ...(message === undefined ? {} : { message }),
    ...(field === undefined ? {} : { field }),
})

const exists = (name: string) =>
    refused('opening_exists', `Opening balances are already entered (${name}). Edit that entry.`)

/** A new book with a bank account and the account that takes the difference. */
async function world() {
    const book = newId()
    await ledger.owner.connection.call('books.createBook', {
        id: book,
        name: book,
        slug: book.toLowerCase(),
        defaultLevel: 'none',
    })
    const bank = await ledger.account('bank', { name: 'Checking', name_key: ':checking' }, book)
    const equity = await ledger.account('equity', {}, book)
    const pair = (amount = 5000): LineOf[] => [
        [bank, amount, 0],
        [equity, 0, amount],
    ]
    const opening = (amount = 5000, set: Row = {}) =>
        ledger.draft(pair(amount), { ...OPENING, date: '2029-12-31', ...set }, book)
    const posted = async (amount = 5000, set: Row = {}) => {
        const draft = await opening(amount, set)
        return { ...draft, ...(await ledger.post(draft)) }
    }
    return { book, bank, equity, pair, opening, posted }
}

const stored = async (id: string) => (await ledger.server.records.get(ENTRIES, id)) as Row

const keyOf = (id: string) =>
    ledger.raw('SELECT opening_key AS key FROM books_journal_entries WHERE id = ?', id)[0]?.key

const live = (book: string) =>
    ledger.raw(
        `SELECT id FROM books_journal_entries
         WHERE book = ? AND origin = 'opening_balance' AND status <> 'void'`,
        book
    ).length

const totalOf = (account: string) => ({
    ...ledger.raw(
        'SELECT debit_total AS debit, credit_total AS credit FROM books_account_totals WHERE account = ?',
        account
    )[0],
})

const voidEntry = (id: string) => ledger.owner.connection.call('books.voidEntry', { id })

describe('one opening entry for a book', () => {
    test('posts as each entry does', async () => {
        const { book, bank, equity, opening } = await world()
        const draft = await opening()
        expect(keyOf(draft.id)).toBe(book)

        await expect(ledger.post(draft)).resolves.toMatchObject({ number: '1', total: 5000 })

        expect(keyOf(draft.id)).toBe(book)
        expect(totalOf(bank)).toEqual({ debit: 5000, credit: 0 })
        expect(totalOf(equity)).toEqual({ debit: 0, credit: 5000 })
    })

    test('a second one is refused at its save, with the name of the first', async () => {
        const { book, opening } = await world()
        const first = await opening()
        await expect(opening()).rejects.toMatchObject(exists('a saved draft'))
        const { number } = await ledger.post(first)
        await expect(opening()).rejects.toMatchObject(exists(`Journal entry ${number}`))
        expect(live(book)).toBe(1)
    })

    test('two opening entries at one time: one is refused', async () => {
        const { book, opening } = await world()
        const results = await Promise.allSettled([opening(), opening()])
        expect(results.map(result => result.status).sort()).toEqual(['fulfilled', 'rejected'])
        expect(results.find(result => result.status === 'rejected')).toMatchObject({
            reason: exists('a saved draft'),
        })
        expect(live(book)).toBe(1)
    })

    test('the key is of each book', async () => {
        const [one, two] = [await world(), await world()]
        await one.opening()
        await expect(two.opening()).resolves.toBeTruthy()
    })

    test('goes with its draft', async () => {
        const { opening } = await world()
        const draft = await opening()
        await ledger.owner.connection.write([{ op: 'delete', collection: ENTRIES, id: draft.id }])
        await expect(opening()).resolves.toBeTruthy()
    })

    test('a correction takes the key from the original', async () => {
        const { book, bank, opening, posted } = await world()
        const original = await posted()
        const correction = await opening(6000, { replaces: original.id })
        expect(keyOf(correction.id)).toBeNull()

        await expect(ledger.post(correction)).resolves.toMatchObject({ number: original.number })

        expect(keyOf(original.id)).toBeNull()
        expect(keyOf(correction.id)).toBe(book)
        expect(live(book)).toBe(1)
        expect(totalOf(bank)).toEqual({ debit: 11_000, credit: 5000 })
        await expect(opening()).rejects.toMatchObject(exists(`Journal entry ${original.number}`))
    })

    test.each([
        'one after the other',
        'at one time',
    ])('two corrections of one entry, posted %s, give one refusal', async order => {
        const { book, opening, posted } = await world()
        const original = await posted()
        const first = await opening(6000, { replaces: original.id })
        const second = await opening(7000, { replaces: original.id })

        const post = [() => ledger.post(first), () => ledger.post(second)] as const
        const results =
            order === 'at one time'
                ? await Promise.allSettled(post.map(run => run()))
                : [
                      ...(await Promise.allSettled([post[0]()])),
                      ...(await Promise.allSettled([post[1]()])),
                  ]

        expect(results.map(result => result.status).sort()).toEqual(['fulfilled', 'rejected'])
        expect(results.find(result => result.status === 'rejected')).toMatchObject({
            reason: exists(`Journal entry ${original.number}`),
        })
        expect(live(book)).toBe(2)
        expect(
            ledger.raw('SELECT id FROM books_journal_entries WHERE opening_key = ?', book)
        ).toHaveLength(1)
    })

    // No client gives a key (`rule_denied`). Server code with full authority does not keep one either
    test('a create by server code keeps no key of an entry that gets none', async () => {
        const { book, posted } = await world()
        const original = await posted()
        const replacement = await ledger.server.records.create(
            ENTRIES,
            entryRow(book, { ...OPENING, replaces: original.id, opening_key: 'stray' })
        )
        const manual = await ledger.server.records.create(
            ENTRIES,
            entryRow(book, { opening_key: 'other' })
        )

        expect(keyOf(replacement.id)).toBeNull()
        expect(keyOf(manual.id)).toBeNull()
    })

    test('a void lets a new one be made', async () => {
        const { book, posted } = await world()
        const first = await posted()
        await voidEntry(first.id)
        expect(keyOf(first.id)).toBeNull()

        await expect(posted(7000)).resolves.toMatchObject({ total: 7000 })
        expect(live(book)).toBe(1)
    })

    // The correction was saved before the void, and a new opening entry after it
    test('a correction of a void one does not post beside a new one', async () => {
        const { opening, posted } = await world()
        const original = await posted()
        const correction = await opening(6000, { replaces: original.id })
        await voidEntry(original.id)
        await opening(7000)

        await expect(ledger.post(correction)).rejects.toMatchObject(exists('a saved draft'))
    })

    test('a correction keeps the origin', async () => {
        const { book, pair, opening, posted } = await world()
        const original = await posted()
        const message =
            'An opening balance entry can be edited only on the Opening balances screen.'
        const notHere = refused('correct_target', message)
        await expect(ledger.draft(pair(), { replaces: original.id }, book)).rejects.toMatchObject(
            notHere
        )
        const manual = await ledger.draft(pair(), {}, book)
        await ledger.post(manual)
        await expect(opening(5000, { replaces: manual.id })).rejects.toMatchObject(notHere)
    })

    test('in a closed period is refused at the post', async () => {
        const { book, opening } = await world()
        const draft = await opening()
        const settings = (await rows(ledger.owner, 'books/settings')).find(row => row.book === book)
        await update(ledger.owner, 'books/settings', String(settings?.id), {
            close_date: '2029-12-31',
        })

        await expect(ledger.post(draft)).rejects.toMatchObject(refused('post_closed'))
        expect(await stored(draft.id)).toMatchObject({ status: 'draft' })
    })

    test('a client sets no key', async () => {
        const { book, opening } = await world()
        await expect(opening(5000, { opening_key: book })).rejects.toMatchObject({
            code: 'rule_denied',
        })
    })
})

describe('the shape of an opening entry', () => {
    async function expectNoPost(entry: { id: string; revision: number }, refusal: object) {
        const balances = () => ledger.raw('SELECT * FROM books_account_balances ORDER BY id')
        const before = balances()
        await expect(ledger.post(entry)).rejects.toMatchObject(refusal)
        expect(await stored(entry.id)).toMatchObject({ status: 'draft', number: null })
        expect(balances()).toEqual(before)
    }

    const repeated = (n: number) =>
        refused(
            'opening_line',
            `Opening balances: line ${n} repeats Checking. Enter one amount for each account.`,
            `lines.${n - 1}`
        )

    test.each<[string, (bank: string, equity: string) => LineOf[]]>([
        [
            'two debits on one account',
            (bank, equity) => [
                [bank, 100, 0],
                [bank, 200, 0],
                [equity, 0, 300],
            ],
        ],
        [
            'a debit and a credit on one account',
            bank => [
                [bank, 500, 0],
                [bank, 0, 500],
            ],
        ],
    ])('refuses %s', async (_name, lines) => {
        const { book, bank, equity } = await world()
        const draft = await ledger.draft(lines(bank, equity), OPENING, book)
        await expectNoPost(draft, repeated(2))
    })

    test.each(['income', 'expense'] as const)('refuses an %s account', async type => {
        const { book, bank } = await world()
        const other = await ledger.account(type, { name: 'Other', name_key: ':other' }, book)
        const draft = await ledger.draft(
            [
                [bank, 100, 0],
                [other, 0, 100],
            ],
            OPENING,
            book
        )
        await expectNoPost(
            draft,
            refused(
                'opening_line',
                'Opening balances: line 2 is on Other, an income or expense account. Use asset, liability and equity accounts.',
                'lines.1'
            )
        )
    })

    test('a refused correction leaves the original posted', async () => {
        const { book, bank, equity, posted } = await world()
        const original = await posted()
        const draft = await ledger.draft(
            [
                [bank, 100, 0],
                [bank, 200, 0],
                [equity, 0, 300],
            ],
            { ...OPENING, replaces: original.id },
            book
        )
        await expectNoPost(draft, repeated(2))
        expect(await stored(original.id)).toMatchObject({ status: 'posted' })
        expect(totalOf(bank)).toEqual({ debit: 5000, credit: 0 })
    })

    test('a journal entry may repeat an account', async () => {
        const { book, bank, equity } = await world()
        const draft = await ledger.draft(
            [
                [bank, 100, 0],
                [bank, 200, 0],
                [equity, 0, 300],
            ],
            {},
            book
        )
        await expect(ledger.post(draft)).resolves.toMatchObject({ total: 300 })
    })

    test('a line above the largest amount is not saved', async () => {
        const { book, bank, opening } = await world()
        const draft = await opening()
        const row = lineRow(book, draft.id, bank, { debit: LARGEST_LINE + 1, position: 3 })
        await expect(
            ledger.owner.connection.write([
                { op: 'update', collection: ENTRIES, id: draft.id, set: { seen: draft.revision } },
                { op: 'insert', collection: LINES, row },
            ])
        ).rejects.toMatchObject(refused('line_amount'))
    })

    test('a total above the largest stored amount is refused', async () => {
        const { book } = await world()
        const lines: LineOf[] = []
        for (let n = 0; n < 10; n++) {
            lines.push([await ledger.account('bank', {}, book), LARGEST_LINE, 0])
            lines.push([await ledger.account('equity', {}, book), 0, LARGEST_LINE])
        }
        const draft = await ledger.draft(lines, OPENING, book)
        await expectNoPost(draft, refused('post_total'))
    })

    test('a month past the largest stored amount is refused', async () => {
        const { book, bank, opening } = await world()
        const row = newId()
        ledger.raw(
            `INSERT INTO books_account_balances
                 (id, book, account, period, month_start, debit_total, credit_total, currency)
             VALUES (?, ?, ?, '2029-12', '2029-12-01', ?, 0, 'USD')`,
            row,
            book,
            bank,
            LARGEST - 50
        )
        const draft = await opening(100)
        await expectNoPost(draft, refused('post_overflow'))
        ledger.raw('DELETE FROM books_account_balances WHERE id = ?', row)
    })
})

describe('the account that takes the difference', () => {
    const equityOf = async (book: string, by: Client = ledger.owner) => {
        const answer = await by.connection.call('books.openingEquityAccount', { book })
        return (answer as { account: string }).account
    }
    const made = (book: string) =>
        ledger.raw(
            `SELECT id FROM books_accounts WHERE book = ? AND detail_type = 'opening_balance_equity'`,
            book
        )

    test('is made at its first need, one time, with one entry of the log', async () => {
        const book = newId()
        await ledger.owner.connection.call('books.createBook', {
            id: book,
            name: book,
            slug: book.toLowerCase(),
            defaultLevel: 'none',
        })
        expect(made(book)).toEqual([])

        const account = await equityOf(book)
        expect(await equityOf(book)).toBe(account)

        expect(await ledger.server.records.get(ACCOUNTS, account)).toMatchObject({
            book,
            name: 'Opening Balance Equity',
            number: '3000',
            type: 'equity',
        })
        expect(made(book)).toHaveLength(1)
        const log = (await rows(ledger.owner, 'core/audit_logs')).filter(
            row => row.resource_id === account
        )
        expect(log).toMatchObject([{ verb: 'created', actor: ledger.owner.id, metadata: { book } }])
    })

    test('two calls at one time make one account', async () => {
        const { book } = await world()
        ledger.raw(`DELETE FROM books_accounts WHERE book = ? AND type = 'equity'`, book)
        const [first, second] = await Promise.all([equityOf(book), equityOf(book)])
        expect(second).toBe(first)
        expect(made(book)).toHaveLength(1)
    })
})
