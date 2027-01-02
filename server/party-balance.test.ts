// `books.partyBalance`: what a customer owes on accounts receivable, and what is owed to a vendor on accounts payable

import { newId, type Row } from '@ferrobase/client'
import { type Client, testClients, update } from '@tinycld/core/server-test-helpers'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { amountOfText } from '../shared/register'
import { type Ledger, LINES, type Posted, startLedger } from '../tests/ledger-world'
import { customerRow, vendorRow } from './test-masters'

let ledger: Ledger
let clients: ReturnType<typeof testClients>
const accounts = { receivable: '', payable: '', bank: '' }

beforeAll(async () => {
    ledger = await startLedger()
    clients = testClients(ledger.server)
    accounts.bank = await ledger.account('bank')
    accounts.receivable = await ledger.account('bank', {
        type: 'accounts_receivable',
        detail_type: 'accounts_receivable',
    })
    accounts.payable = await ledger.account('bank', {
        type: 'accounts_payable',
        detail_type: 'accounts_payable',
    })
})

afterAll(async () => {
    clients?.close()
    await ledger?.stop()
})

type Kind = 'customer' | 'vendor'

async function party(kind: Kind, book = ledger.books.main) {
    const row = kind === 'customer' ? customerRow(book) : vendorRow(book)
    await ledger.server.records.create(`books/${kind}s`, row)
    return row.id
}

/** The answer of the server: debits less credits, as text. */
const netOf = async (kind: Kind, id: string, by: Client = ledger.owner, book?: string) => {
    const found = await by.connection.call('books.partyBalance', {
        book: book ?? ledger.books.main,
        party: kind,
        id,
    })
    return (found as { net: string }).net
}

const TYPE_OF = { customer: 'accounts_receivable', vendor: 'accounts_payable' } as const

/** What a screen shows of it. */
const balance = async (kind: Kind, id: string, by?: Client, book?: string) =>
    amountOfText(TYPE_OF[kind], await netOf(kind, id, by, book))

/** A draft that moves `amount` between two accounts. Only the line of `on` names the party. */
async function entry(on: string, off: string, amount: number, named: Row) {
    const draft = await ledger.draft([
        [amount < 0 ? off : on, Math.abs(amount), 0],
        [amount < 0 ? on : off, 0, Math.abs(amount)],
    ])
    await ledger.owner.connection.write(
        [
            {
                op: 'update',
                collection: 'books/journal_entries',
                id: draft.id,
                set: { seen: draft.revision },
            },
            {
                op: 'update',
                collection: LINES,
                id: draft.lines[amount < 0 ? 1 : 0] as string,
                set: named,
            },
        ],
        { jsonFields: new Set() }
    )
    return { ...draft, revision: draft.revision + 1 }
}

async function posted(on: string, amount: number, named: Row) {
    const made = await entry(on, accounts.bank, amount, named)
    const done: Posted = await ledger.post(made)
    return { ...made, ...done }
}

const voidEntry = (id: string) => ledger.owner.connection.call('books.voidEntry', { id })

describe('the balance', () => {
    test('of a customer is the debits less the credits on accounts receivable', async () => {
        const buyer = await party('customer')
        const other = await party('customer')
        await posted(accounts.receivable, 12_000, { customer: buyer })
        await posted(accounts.receivable, -2000, { customer: buyer })
        await posted(accounts.receivable, 500, { customer: other })

        expect(await balance('customer', buyer)).toBe(10_000)
        expect(await balance('customer', other)).toBe(500)
    })

    test('of a vendor is the credits less the debits on accounts payable', async () => {
        const seller = await party('vendor')
        await posted(accounts.payable, -7000, { vendor: seller })
        await posted(accounts.payable, 1000, { vendor: seller })

        expect(await balance('vendor', seller)).toBe(6000)
    })

    test('is negative for a credit', async () => {
        const buyer = await party('customer')
        const seller = await party('vendor')
        await posted(accounts.receivable, -300, { customer: buyer })
        await posted(accounts.payable, 400, { vendor: seller })

        expect(await balance('customer', buyer)).toBe(-300)
        expect(await balance('vendor', seller)).toBe(-400)
    })

    test('has no draft, and nothing of a void entry', async () => {
        const buyer = await party('customer')
        await entry(accounts.receivable, accounts.bank, 700, { customer: buyer })
        expect(await balance('customer', buyer)).toBe(0)

        const made = await posted(accounts.receivable, 900, { customer: buyer })
        expect(await balance('customer', buyer)).toBe(900)
        await voidEntry(made.id)
        expect(await balance('customer', buyer)).toBe(0)
    })

    test('of a vendor has no draft', async () => {
        const seller = await party('vendor')
        await entry(accounts.payable, accounts.bank, -700, { vendor: seller })

        expect(await balance('vendor', seller)).toBe(0)
    })

    // Each account holds its totals below 2^53, and a party can be on two accounts
    test('above 2^53 is the exact text, which no number of a screen holds', async () => {
        const buyer = await party('customer')
        const receivable = async () =>
            ledger.account('bank', {
                type: 'accounts_receivable',
                detail_type: 'accounts_receivable',
            })
        const on = [await receivable(), await receivable()]
        const off = [await ledger.account('bank'), await ledger.account('bank')]
        const line = 1_000_000_000_000_000
        for (let at = 0; at < 10; at++) {
            const made = await entry(
                on[at % 2] as string,
                off[at % 2] as string,
                at === 9 ? line - 1 : line,
                { customer: buyer }
            )
            await ledger.post(made)
        }

        expect(await netOf('customer', buyer)).toBe('9999999999999999')
        expect(await balance('customer', buyer)).toBeNull()
    })

    test('has no line of another type of account', async () => {
        const buyer = await party('customer')
        const seller = await party('vendor')
        await posted(accounts.bank, 100, { customer: buyer })
        await posted(accounts.payable, 200, { customer: buyer })
        await posted(accounts.receivable, 300, { vendor: seller })

        expect(await balance('customer', buyer)).toBe(0)
        expect(await balance('vendor', seller)).toBe(0)
    })

    // The owner reads both books
    test.each([
        'customer',
        'vendor',
    ] as const)('of a %s of another book is that of an id that does not exist', async kind => {
        const other = await party(kind, ledger.books.second)
        const make = async (type: 'accounts_receivable' | 'accounts_payable') =>
            ledger.account('bank', { type, detail_type: type }, ledger.books.second)
        const on = await make(kind === 'customer' ? 'accounts_receivable' : 'accounts_payable')
        const off = await ledger.account('bank', {}, ledger.books.second)
        const lines: [string, number, number][] = [
            [on, 100, 0],
            [off, 0, 100],
        ]
        const book = ledger.books.second
        const draft = await ledger.draft(lines, {}, book)
        ledger.raw(
            `UPDATE books_journal_lines SET ${kind === 'customer' ? 'customer' : 'vendor'} = ?
                 WHERE id = ?`,
            other,
            draft.lines[0] as string
        )
        await ledger.post(draft)
        expect(await balance(kind, other, ledger.owner, book)).not.toBe(0)

        expect(await balance(kind, other)).toBe(0)
        expect(await balance(kind, newId())).toBe(0)
    })
})

describe('who reads the balance', () => {
    const noAccess = {
        code: 'rejected',
        reason: 'book_no_access',
        message: 'You do not have access to this book.',
    }

    test('each person who reads the book', async () => {
        const buyer = await party('customer')
        await posted(accounts.receivable, 100, { customer: buyer })

        for (const who of ['reader', 'keeper', 'manager', 'books', 'owner'] as const) {
            expect(await balance('customer', buyer, await ledger.person(who)), who).toBe(100)
        }
    })

    test('no person who does not', async () => {
        const buyer = await party('customer', ledger.books.second)
        const guest = await clients.signIn('guest')
        const read = (by: Client) => balance('customer', buyer, by, ledger.books.second)

        await expect(read(await ledger.person('keeper'))).rejects.toMatchObject(noAccess)
        await expect(read(guest)).rejects.toMatchObject(noAccess)
        await expect(balance('customer', buyer, ledger.owner, newId())).rejects.toMatchObject(
            noAccess
        )
    })

    test('an archived book is still read', async () => {
        const buyer = await party('customer')
        const archive = (archived: boolean) =>
            update(ledger.owner, 'books/books', ledger.books.main, { archived })
        await archive(true)
        try {
            expect(await balance('customer', buyer)).toBe(0)
        } finally {
            await archive(false)
        }
    })

    // The membership goes with no hook, so the row of `book_access` stays: the state before the rows follow
    test('a removed member is refused before the rows follow', async () => {
        const book = ledger.books.second
        const admin = await ledger.person('other')
        const buyer = await party('customer', book)
        expect(await balance('customer', buyer, admin, book)).toBe(0)
        ledger.raw('DELETE FROM books_book_members WHERE user = ? AND book = ?', admin.id, book)

        await expect(balance('customer', buyer, admin, book)).rejects.toMatchObject(noAccess)
    })

    test('a request with another party is not valid', async () => {
        await expect(
            ledger.owner.connection.call('books.partyBalance', {
                book: ledger.books.main,
                party: 'employee',
                id: newId(),
            })
        ).rejects.toMatchObject({ reason: 'bad_arguments' })
    })

    test('lines of another book do not count for a party of this one', async () => {
        const buyer = await party('customer')
        const bank = await ledger.account('bank', {}, ledger.books.second)
        const on = await ledger.account(
            'bank',
            { type: 'accounts_receivable', detail_type: 'accounts_receivable' },
            ledger.books.second
        )
        const made = await ledger.draft(
            [
                [on, 100, 0],
                [bank, 0, 100],
            ],
            {},
            ledger.books.second
        )
        // No write of a record makes such a line
        ledger.raw(
            'UPDATE books_journal_lines SET customer = ? WHERE id = ?',
            buyer,
            made.lines[0] as string
        )
        await ledger.post(made)

        expect(await balance('customer', buyer)).toBe(0)
    })
})
