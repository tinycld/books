// Each entry of the log of a collection of Books names its book, so that the history of a record that is gone finds it

import { connect, newId, type Row } from '@ferrobase/client'
import {
    type Client,
    insert,
    remove,
    rows,
    startCoreServer,
    type TestServer,
    update,
} from '@tinycld/core/server-test-helpers'
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest'
import { AUDITED, withBookIn } from './audited'
import { emailOf, OWNER, TEST_ENV } from './test-books'
import { accountRow } from './test-ledger'
import { agencyRow } from './test-masters'

const LOG = 'core/audit_logs'

let server: TestServer
let owner: Client
let guest = ''
let main = ''
let third = ''

async function signedIn(email: string): Promise<Client> {
    const { id, token } = await server.signInAs(email)
    const url = `${server.url.replace(/^http/, 'ws')}/ws`
    const connection = connect({ url, auth: () => token })
    await vi.waitFor(() => expect(connection.status()).toBe('open'), { timeout: 5_000 })
    return { id, connection }
}

const rowOfMain = async (address: string) => {
    const row = (await rows(owner, address)).find(found => found.book === main)
    if (row === undefined) throw new Error(`no row of the main book in ${address}`)
    return String(row.id)
}

/** Writes a record, changes it and deletes it. */
async function lifeOf(address: string, row: Row & { id: string }, set: Row) {
    await insert(owner, address, row)
    await update(owner, address, row.id, set)
    await remove(owner, address, row.id)
    return { id: row.id, book: main, events: 3 }
}

async function changeOf(address: string, set: Row) {
    const id = await rowOfMain(address)
    await update(owner, address, id, set)
    return { id, book: main, events: 1 }
}

const party = () => ({ id: newId(), book: main, display_name: `N ${newId()}` })

// A row of server code, which a person then deletes
async function deleteOf(address: string, row: Row & { id: string }) {
    await server.records.create(address, row)
    await remove(owner, address, row.id)
    return { id: row.id, book: main, events: 1 }
}

// The type asks for a write of each audited collection
const WRITES: Record<
    keyof typeof AUDITED,
    () => Promise<{ id: string; book: string | undefined; events: number }>
> = {
    'books/books': async () => {
        await update(owner, 'books/books', third, { archived: true })
        return { id: third, book: third, events: 1 }
    },
    'books/book_members': () =>
        lifeOf(
            'books/book_members',
            { id: newId(), book: main, user: guest, role: 'read_only' },
            { role: 'bookkeeper' }
        ),
    // An admin of Books is of no book
    'books/admins': async () => {
        // A guest never is a Books admin
        const { id: member } = await server.signInAs(emailOf('keeper'))
        const row = { id: newId(), user: member }
        await insert(owner, 'books/admins', row)
        return { id: row.id, book: undefined, events: 1 }
    },
    'books/settings': () => changeOf('books/settings', { phone: '555' }),
    'books/doc_sequences': () => changeOf('books/doc_sequences', { prefix: 'A-' }),
    'books/accounts': () => {
        // The server gives the other fields of the row
        const { id, book, name, type, detail_type } = accountRow(main, { name: 'Petty cash' })
        const row = { id, book, name, type, detail_type }
        return lifeOf('books/accounts', row, { description: 'The cash box' })
    },
    'books/close_overrides': async () => {
        const row = {
            id: newId(),
            book: main,
            user: guest,
            reason: 'A late bill',
            expires_at: Date.now() + 3_600_000,
        }
        await insert(owner, 'books/close_overrides', row)
        return { id: row.id, book: main, events: 1 }
    },
    'books/customers': () => lifeOf('books/customers', party(), { notes: 'Changed' }),
    'books/vendors': () => lifeOf('books/vendors', party(), { notes: 'Changed' }),
    'books/party_contacts': async () => {
        const customer = await insert(owner, 'books/customers', party())
        const row = { id: newId(), book: main, name: 'Ada', customer: customer.id }
        return lifeOf('books/party_contacts', row, { role: 'Buyer' })
    },
    'books/tax_agencies': async () => {
        const account = await server.records.create(
            'books/accounts',
            accountRow(main, { name: 'Tax', name_key: ':tax', full_name: 'Tax' })
        )
        return deleteOf('books/tax_agencies', agencyRow(main, account.id))
    },
}

beforeAll(async () => {
    server = await startCoreServer(TEST_ENV)
    owner = await signedIn(OWNER)
    guest = (await server.signInAs(emailOf('guest'))).id
    const books = await rows(owner, 'books/books')
    main = String(books.find(row => row.slug === 'main')?.id)
    third = String(books.find(row => row.slug === 'third')?.id)
})

afterAll(async () => {
    owner?.connection.close()
    await server?.stop()
})

const eventsOf = async (verb: string, ids: string[]) =>
    (await rows(owner, LOG)).filter(
        row => row.verb === verb && ids.includes(String(row.resource_id))
    )
const bookIn = (entry: Row) => (entry.metadata as { book?: string } | null)?.book

describe('the book of an entry of the log', () => {
    test('is added to the metadata that an entry has', () => {
        expect(withBookIn({ from: 'x' }, 'b')).toEqual({ from: 'x', book: 'b' })
        expect(withBookIn(null, 'b')).toEqual({ book: 'b' })
        expect(withBookIn(undefined, undefined)).toEqual({ book: undefined })
    })

    test('is the book of each row of one write over two books', async () => {
        const accounts = [main, third].map(book => {
            const { id, name, type, detail_type } = accountRow(book, { name: `Till ${newId()}` })
            return { id, book, name, type, detail_type }
        })
        await owner.connection.write(
            accounts.map(row => ({ op: 'insert', collection: 'books/accounts', row }))
        )

        const entries = await eventsOf(
            'created',
            accounts.map(account => account.id)
        )
        expect(entries.map(bookIn).sort()).toEqual([main, third].sort())
    })

    // The other rows of a book go with no entry of their own: one entry counts them
    test('is the book of each entry of the delete of a book', async () => {
        const book = newId()
        await owner.connection.call('books.createBook', {
            id: book,
            name: 'Gone',
            slug: 'gone',
            defaultLevel: 'none',
        })
        await owner.connection.call('books.deleteBook', { id: book })

        for (const verb of ['deleted', 'books.rows_removed']) {
            expect((await eventsOf(verb, [book])).map(bookIn), verb).toEqual([book])
        }
    })
})

describe.each(Object.keys(AUDITED) as (keyof typeof AUDITED)[])('the log of %s', address => {
    test('names the book of each change', async () => {
        const { id, book, events } = await WRITES[address]()

        // The entry is in the transaction of its change, so it is there now
        const entries = (await rows(owner, LOG)).filter(
            row => row.resource_type === address && row.resource_id === id
        )
        expect(entries).toHaveLength(events)
        for (const entry of entries) {
            const metadata = entry.metadata as { book?: string } | null
            expect(metadata?.book, String(entry.verb)).toBe(book)
        }
    })
})
