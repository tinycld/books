// The customer or vendor of a journal line: its rules, and that each write of lines keeps it

import { newId, type Row } from '@ferrobase/client'
import { type Client, rows } from '@tinycld/core/server-test-helpers'
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'vitest'
import {
    DAY,
    ENTRIES,
    expectCleanBooks,
    type Ledger,
    LINES,
    startLedger,
} from '../tests/ledger-world'
import { staleAccess } from '../tests/stale-access'
import { accountRow, entryRow, lineRow } from './test-ledger'
import { customerRow, vendorRow } from './test-masters'

const CUSTOMERS = 'books/customers'
const VENDORS = 'books/vendors'
const LOG = 'core/audit_logs'

let ledger: Ledger
let cash = ''
let income = ''

beforeAll(async () => {
    ledger = await startLedger({ 'test.cron': 'held' })
    cash = await ledger.account('bank')
    income = await ledger.account('income')
})

afterEach(() => expectCleanBooks(ledger))

afterAll(async () => {
    await ledger?.stop()
})

const rejected = (reason: string, message: string, field?: string) => ({
    code: 'rejected',
    reason,
    message,
    ...(field === undefined ? {} : { field }),
})
const bothParties = rejected('line_party', 'A line can name a customer or a vendor, not both.')
const inactiveParty = (name: string, field: 'customer' | 'vendor') =>
    rejected('party_inactive', `${name} is inactive. Choose an active customer or vendor.`, field)
const otherBook = (field: string) =>
    rejected('book_link', 'This belongs to a different book.', field)
const onLines = (name: string) =>
    rejected('party_in_use', `${name} is on journal lines. Make it inactive instead.`)

async function party(collection: typeof CUSTOMERS | typeof VENDORS, set: Row = {}) {
    const book = (set.book as string | undefined) ?? ledger.books.main
    const row = collection === CUSTOMERS ? customerRow(book) : vendorRow(book)
    const name = `Party ${newId()}`
    const made = { ...row, display_name: name, ...set }
    await ledger.server.records.create(collection, made)
    return { id: made.id, name: made.display_name as string }
}
const customer = (set: Row = {}) => party(CUSTOMERS, set)
const vendor = (set: Row = {}) => party(VENDORS, set)
const retire = (collection: string, id: string) =>
    ledger.server.records.update(collection, id, { inactive: true })

type Write = Parameters<Client['connection']['write']>[0][number]
const send = (writes: Write[], by: Client = ledger.owner) =>
    by.connection.write(writes, { jsonFields: new Set() })
const insert = (collection: string, row: Row & { id: string }): Write => ({
    op: 'insert',
    collection,
    row,
})
const change = (collection: string, id: string, set: Row): Write => ({
    op: 'update',
    collection,
    id,
    set,
})
const drop = (collection: string, id: string): Write => ({ op: 'delete', collection, id })

const clientEntry = (set: Row = {}) => ({
    id: newId(),
    book: ledger.books.main,
    date: DAY,
    doc_type: 'journal',
    origin: 'manual',
    ...set,
})

const lineOf = (entry: string, set: Row = {}) =>
    lineRow(ledger.books.main, entry, cash, { position: 1, ...set })

/** A balanced draft as a client saves it. `debit` and `credit` are the values of its two lines. */
async function draft(debit: Row = {}, credit: Row = {}, set: Row = {}) {
    const entry = clientEntry(set)
    const lines = [
        lineOf(entry.id, debit),
        lineOf(entry.id, { account: income, debit: 0, credit: 100, position: 2, ...credit }),
    ]
    await send([insert(ENTRIES, entry), ...lines.map(line => insert(LINES, line))])
    return { id: entry.id, lines: lines.map(line => line.id) as [string, string] }
}

const post = async (id: string) => {
    const entry = await ledger.server.records.get(ENTRIES, id)
    return ledger.post({ id, revision: Number(entry?.revision) })
}

/** The party of each line of an entry, in the order of the lines. */
const partiesOf = (entry: string) =>
    ledger
        .raw(
            'SELECT customer, vendor FROM books_journal_lines WHERE entry = ? ORDER BY position, id',
            entry
        )
        .map(row => [row.customer, row.vendor])

const reversalOf = (entry: string) =>
    String(ledger.raw('SELECT id FROM books_journal_entries WHERE reverses = ?', entry)[0]?.id)

const line = async (id: string) => (await ledger.server.records.get(LINES, id)) as Row

describe('a line names at most one party', () => {
    test('a new line and a changed line with both are refused', async () => {
        const buyer = await customer()
        const seller = await vendor()
        await expect(draft({ customer: buyer.id, vendor: seller.id })).rejects.toMatchObject(
            bothParties
        )

        const made = await draft({ customer: buyer.id })
        await expect(
            send([
                change(ENTRIES, made.id, { seen: 1 }),
                change(LINES, made.lines[0], { vendor: seller.id }),
            ])
        ).rejects.toMatchObject(bothParties)
        expect(partiesOf(made.id)[0]).toEqual([buyer.id, null])

        await send([
            change(ENTRIES, made.id, { seen: 1 }),
            change(LINES, made.lines[0], { customer: null, vendor: seller.id }),
        ])
        expect(partiesOf(made.id)[0]).toEqual([null, seller.id])
    })

    test('an empty text is no party', async () => {
        const made = await draft({ customer: '', vendor: '' })
        expect(partiesOf(made.id)[0]).toEqual([null, null])
    })

    test('server code is refused too', async () => {
        const buyer = await customer()
        const seller = await vendor()
        const entry = await ledger.server.records.create(ENTRIES, entryRow(ledger.books.main))
        const both = lineRow(ledger.books.main, entry.id, cash, {
            customer: buyer.id,
            vendor: seller.id,
        })
        await expect(ledger.server.records.create(LINES, both)).rejects.toThrow('not both')
    })
})

// The two fields have no rule of their own: they follow the rules of the lines
describe.each(['customer', 'vendor'] as const)('who sets the %s of a line', field => {
    const make = field === 'customer' ? customer : vendor
    const setOn = (by: Client, { id, lines }: Awaited<ReturnType<typeof draft>>, to: string) =>
        send([change(ENTRIES, id, { seen: 1 }), change(LINES, lines[0], { [field]: to })], by)

    test('a person who may write, and no other', async () => {
        const { id: to } = await make()
        const made = await draft()

        await expect(setOn(await ledger.person('reader'), made, to)).rejects.toMatchObject({
            code: 'rule_denied',
        })
        expect((await line(made.lines[0]))[field]).toBeNull()

        await setOn(await ledger.person('keeper'), made, to)
        expect((await line(made.lines[0]))[field]).toBe(to)
    })
})

// It leaves the reader with stale rows of the access, so it comes after the tests that need the rows of a reader
test('a person whose right ended before the rows followed sets no party', async () => {
    const buyer = await customer()
    const seller = await vendor()
    const made = await draft()
    const reader = await ledger.person('reader')
    await staleAccess(ledger.server, ledger.owner, reader.id, ledger.books.main)

    const sets: Row[] = [{ customer: buyer.id }, { vendor: seller.id }]
    for (const set of sets) {
        await expect(
            send([change(ENTRIES, made.id, { seen: 1 }), change(LINES, made.lines[0], set)], reader)
        ).rejects.toMatchObject(
            rejected('book_read_only', 'Your access to this book is read-only.')
        )
    }
    expect(await line(made.lines[0])).toMatchObject({ customer: null, vendor: null })
})

describe('the party is of the book of the line', () => {
    // The owner has a right in both books
    test.each(['customer', 'vendor'] as const)('a %s of another book is refused', async field => {
        const make = field === 'customer' ? customer : vendor
        const other = await make({ book: ledger.books.second })
        const own = await make()

        await expect(draft({ [field]: other.id })).rejects.toMatchObject(otherBook(field))

        const made = await draft({ [field]: own.id })
        await expect(
            send([
                change(ENTRIES, made.id, { seen: 1 }),
                change(LINES, made.lines[0], { [field]: other.id }),
            ])
        ).rejects.toMatchObject(otherBook(field))
        expect((await line(made.lines[0]))[field]).toBe(own.id)
    })

    test.each(['customer', 'vendor'] as const)('a %s that is not there is refused', async field => {
        await expect(draft({ [field]: newId() })).rejects.toMatchObject({ code: 'invalid_row' })
    })
})

describe('an inactive party', () => {
    test.each([
        ['customer', CUSTOMERS],
        ['vendor', VENDORS],
    ] as const)('a new line and a change refuse an inactive %s', async (field, collection) => {
        const active = await party(collection)
        const dormant = await party(collection)
        await retire(collection, dormant.id)
        const refusal = inactiveParty(dormant.name, field)

        await expect(draft({ [field]: dormant.id })).rejects.toMatchObject(refusal)

        const made = await draft({ [field]: active.id })
        await expect(
            send([
                change(ENTRIES, made.id, { seen: 1 }),
                change(LINES, made.lines[0], { [field]: dormant.id }),
            ])
        ).rejects.toMatchObject(refusal)
        expect((await line(made.lines[0]))[field]).toBe(active.id)
    })

    test('a line keeps a party that became inactive, and the entry posts', async () => {
        const buyer = await customer()
        const made = await draft({ customer: buyer.id })
        await retire(CUSTOMERS, buyer.id)

        await send([
            change(ENTRIES, made.id, { seen: 1 }),
            change(LINES, made.lines[0], { memo: 'new memo' }),
        ])
        // A delete and a new insert of one id are one change of the line
        const again = lineOf(made.id, { id: made.lines[0], customer: buyer.id })
        await send([
            change(ENTRIES, made.id, { seen: 2 }),
            drop(LINES, made.lines[0]),
            insert(LINES, again),
        ])
        await post(made.id)

        expect(partiesOf(made.id)[0]).toEqual([buyer.id, null])
    })

    // One write can name more parties than one list of a filter takes
    test('one of 150 parties of one write is found', async () => {
        const parties: Awaited<ReturnType<typeof customer>>[] = []
        for (let at = 0; at < 150; at++) parties.push(await customer())
        const last = parties[parties.length - 1]
        await retire(CUSTOMERS, last.id)
        const entry = clientEntry()

        await expect(
            send([
                insert(ENTRIES, entry),
                ...parties.map(({ id }, at) =>
                    insert(LINES, lineOf(entry.id, { customer: id, position: at + 1 }))
                ),
            ])
        ).rejects.toMatchObject(inactiveParty(last.name, 'customer'))
        expect(await ledger.server.records.get(ENTRIES, entry.id)).toBeNull()
    })

    // Only the post of a bill payment and of a write-off writes their lines: an inactive party stops neither
    test.each(['bill_payment', 'write_off'])('server code writes it on a %s', async docType => {
        const seller = await vendor()
        await retire(VENDORS, seller.id)
        const row = entryRow(ledger.books.main, { doc_type: docType, origin: 'document' })
        const entry = await ledger.server.records.create(ENTRIES, row)

        const made = await ledger.server.records.create(
            LINES,
            lineRow(ledger.books.main, entry.id, cash, { vendor: seller.id })
        )

        expect((await line(made.id)).vendor).toBe(seller.id)
    })

    // The control of the test above: the full authority of server code is not the exemption
    test('server code does not write it on a journal entry', async () => {
        const seller = await vendor()
        await retire(VENDORS, seller.id)
        const row = entryRow(ledger.books.main)
        const entry = await ledger.server.records.create(ENTRIES, row)

        await expect(
            ledger.server.records.create(
                LINES,
                lineRow(ledger.books.main, entry.id, cash, { vendor: seller.id })
            )
        ).rejects.toMatchObject({
            message: expect.stringContaining(inactiveParty(seller.name, 'vendor').message),
        })
    })

    test('a replacement keeps it, refuses another one, and posts', async () => {
        const kept = await customer()
        const seller = await vendor()
        const other = await customer()
        const original = await draft({ customer: kept.id }, { vendor: seller.id })
        await post(original.id)
        await retire(CUSTOMERS, kept.id)
        await retire(VENDORS, seller.id)
        await retire(CUSTOMERS, other.id)

        await expect(
            draft({ customer: kept.id }, { customer: other.id }, { replaces: original.id })
        ).rejects.toMatchObject(inactiveParty(other.name, 'customer'))
        const replacement = await draft(
            { customer: kept.id },
            { vendor: seller.id },
            { replaces: original.id }
        )
        await post(replacement.id)

        const parties = [
            [kept.id, null],
            [null, seller.id],
        ]
        expect(partiesOf(replacement.id)).toEqual(parties)
        // The post of a correction voids the original: its reversal has the parties too
        expect(partiesOf(reversalOf(original.id))).toEqual(parties)
        expect(partiesOf(original.id)).toEqual(parties)
    })
})

describe('each write of lines keeps the party', () => {
    async function posted(set: Row = {}) {
        const buyer = await customer()
        const seller = await vendor()
        const made = await draft({ customer: buyer.id }, { vendor: seller.id }, set)
        await post(made.id)
        const parties = [
            [buyer.id, null],
            [null, seller.id],
        ]
        return { ...made, parties, buyer, seller }
    }

    test('a post', async () => {
        const made = await posted()
        expect(partiesOf(made.id)).toEqual(made.parties)
    })

    test('a posted line takes no other party', async () => {
        const made = await posted()
        const other = await customer()

        await expect(
            send([change(LINES, made.lines[0], { customer: other.id })])
        ).rejects.toMatchObject({
            code: 'rejected',
            reason: 'line_fixed',
            message: expect.stringContaining('is posted, so its lines cannot change.'),
        })
        expect(partiesOf(made.id)).toEqual(made.parties)
    })

    test.each(['active', 'inactive'])('a void, with an %s party', async state => {
        const made = await posted()
        if (state === 'inactive') {
            await retire(CUSTOMERS, made.buyer.id)
            await retire(VENDORS, made.seller.id)
        }
        await ledger.owner.connection.call('books.voidEntry', { id: made.id })

        expect(partiesOf(reversalOf(made.id))).toEqual(made.parties)
    })

    test.each(['active', 'inactive'])('a reversal, with an %s party', async state => {
        const made = await posted()
        if (state === 'inactive') {
            await retire(CUSTOMERS, made.buyer.id)
            await retire(VENDORS, made.seller.id)
        }
        const id = newId()
        await ledger.owner.connection.call('books.reverseEntry', {
            id: made.id,
            newId: id,
            date: '2030-06-01',
        })

        expect(partiesOf(id)).toEqual(made.parties)
    })

    test('an automatic reversal', async () => {
        const made = await posted({ date: '2025-05-31', auto_reverse_on: '2025-06-01' })
        await retire(CUSTOMERS, made.buyer.id)

        await ledger.server.cron.run('books', 'books.auto-reverse')
        await ledger.server.jobs.drain({ withinMs: 60_000 })

        expect(partiesOf(reversalOf(made.id))).toEqual(made.parties)
    })

    test('a post of a transfer', async () => {
        const buyer = await customer()
        const bank = await ledger.account('bank')
        const entry = clientEntry({ doc_type: 'transfer' })
        await send([
            insert(ENTRIES, entry),
            insert(LINES, lineOf(entry.id, { account: bank, debit: 0, credit: 100 })),
            insert(LINES, lineOf(entry.id, { position: 2, customer: buyer.id })),
        ])
        await post(entry.id)

        expect(partiesOf(entry.id)).toEqual([
            [null, null],
            [buyer.id, null],
        ])
    })

    // The screen of the opening balances writes its entry again from one amount for each account
    test.each(['customer', 'vendor'] as const)('an opening entry has no %s', async field => {
        const equity = (
            await ledger.server.records.create(
                'books/accounts',
                accountRow(ledger.books.third, {
                    name: `Equity ${newId()}`,
                    name_key: `:${newId()}`,
                    type: 'equity',
                    detail_type: 'owners_equity',
                })
            )
        ).id
        const bank = await ledger.account('bank', {}, ledger.books.third)
        const own = await (field === 'customer' ? customer : vendor)({ book: ledger.books.third })
        const set = { book: ledger.books.third }
        const entry = clientEntry({ ...set, origin: 'opening_balance' })
        const lines = [
            lineRow(ledger.books.third, entry.id, bank, { position: 1 }),
            lineRow(ledger.books.third, entry.id, equity, {
                debit: 0,
                credit: 100,
                position: 2,
                [field]: own.id,
            }),
        ]
        await send([insert(ENTRIES, entry), ...lines.map(row => insert(LINES, row))])

        await expect(post(entry.id)).rejects.toMatchObject(
            rejected(
                'opening_line',
                'Opening balances: line 2 names a customer or a vendor. An opening balance has neither.',
                'lines.1'
            )
        )
        await send([drop(ENTRIES, entry.id)])
    })
})

describe('the delete of a party', () => {
    test.each([
        ['customer', CUSTOMERS],
        ['vendor', VENDORS],
    ] as const)('a %s on a draft or a posted line stays', async (field, collection) => {
        const onDraft = await party(collection)
        const onPosted = await party(collection)
        const unused = await party(collection)
        await draft({ [field]: onDraft.id })
        const made = await draft({ [field]: onPosted.id })
        await post(made.id)

        for (const { id, name } of [onDraft, onPosted]) {
            await expect(send([drop(collection, id)])).rejects.toMatchObject(onLines(name))
            expect(await ledger.server.records.get(collection, id)).not.toBeNull()
        }
        await send([drop(collection, unused.id)])
        expect(await ledger.server.records.get(collection, unused.id)).toBeNull()
    })

    test('the refusal of the sub-customers comes first', async () => {
        const top = await customer()
        await customer({ parent: top.id })
        await draft({ customer: top.id })

        await expect(send([drop(CUSTOMERS, top.id)])).rejects.toMatchObject(
            rejected('party_in_use', 'This customer has sub-customers, so it cannot be deleted.')
        )
    })
})

describe('the log of a save', () => {
    const lastNote = async (id: string) => {
        const found = (await rows(ledger.owner, LOG))
            .filter(row => row.resource_id === id)
            .sort((a, b) => String(a.id).localeCompare(String(b.id)))
        return (found.at(-1)?.metadata as { lines: { lines: Row[] } }).lines.lines
    }

    test('has the ids of the old and the new party, and no name or tax ID', async () => {
        const buyer = await customer()
        const seller = await vendor({ tax_id_type: 'ein', tax_id: '12-3456789' })
        const made = await draft({ customer: buyer.id })
        await send([
            change(ENTRIES, made.id, { seen: 1 }),
            change(LINES, made.lines[0], { customer: null, vendor: seller.id }),
        ])

        const [noted] = await lastNote(made.id)
        expect(noted).toMatchObject({
            op: 'update',
            customer: null,
            vendor: seller.id,
            old: { customer: buyer.id, vendor: null },
        })
        const all = JSON.stringify(
            (await rows(ledger.owner, LOG)).filter(row => row.resource_id === made.id)
        )
        for (const secret of [buyer.name, seller.name, '3456789']) {
            expect(all).not.toContain(secret)
        }
    })

    test('a change of only the party is a change of the line', async () => {
        const buyer = await customer()
        const made = await draft()
        await send([
            change(ENTRIES, made.id, { seen: 1 }),
            change(LINES, made.lines[0], { customer: buyer.id }),
        ])

        expect(await lastNote(made.id)).toMatchObject([{ op: 'update', customer: buyer.id }])
    })
})
