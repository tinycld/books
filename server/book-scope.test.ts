// No link of a row crosses two books. The person of each test has the right to write in both books.

import { type Connection, connect, newId, type Row } from '@ferrobase/client'
import {
    type Client,
    rows,
    startCoreServer,
    type TestServer,
} from '@tinycld/core/server-test-helpers'
import { afterAll, beforeAll, expect, test, vi } from 'vitest'
import { OWNER, TEST_ENV } from './test-books'
import { accountRow, entryRow, lineRow } from './test-ledger'

const ENTRIES = 'books/journal_entries'
const LINES = 'books/journal_lines'

let server: TestServer
let connection: Connection
let owner: Client

interface Book {
    book: string
    account: string
    entry: string
    line: string
    posted: string
}
const main: Book = { book: '', account: '', entry: '', line: '', posted: '' }
const second: Book = { ...main }

beforeAll(async () => {
    server = await startCoreServer(TEST_ENV)
    const { id, token } = await server.signInAs(OWNER)
    const url = `${server.url.replace(/^http/, 'ws')}/ws`
    connection = connect({ url, auth: () => token })
    await vi.waitFor(() => expect(connection.status()).toBe('open'), { timeout: 5_000 })
    owner = { id, connection }
    const found = await rows(owner, 'books/books')
    for (const [slug, into] of [
        ['main', main],
        ['second', second],
    ] as const) {
        into.book = String(found.find(row => row.slug === slug)?.id)
        into.account = (await server.records.create('books/accounts', accountRow(into.book))).id
        into.entry = (await server.records.create(ENTRIES, entryRow(into.book))).id
        into.line = (
            await server.records.create(LINES, lineRow(into.book, into.entry, into.account))
        ).id
        into.posted = (
            await server.records.create(
                ENTRIES,
                entryRow(into.book, { status: 'posted', number: '1' })
            )
        ).id
    }
})

afterAll(async () => {
    connection?.close()
    await server?.stop()
})

type Write = Parameters<Connection['write']>[0][number]

const otherBook = {
    code: 'rejected',
    reason: 'book_link',
    message: 'This belongs to a different book.',
}
const fixed = { code: 'rejected', reason: 'field_fixed' }

// The entry is stated with its revision, as a client does. A draft of server code has none: 0
const statement = (): Write => ({
    op: 'update',
    collection: ENTRIES,
    id: main.entry,
    set: { seen: revision },
})
let revision = 0

const insert = (collection: string, row: Row & { id: string }): Write => ({
    op: 'insert',
    collection,
    row,
})
const update = (collection: string, id: string, set: Row): Write => ({
    op: 'update',
    collection,
    id,
    set,
})
const line = (set: Row) => lineRow(main.book, main.entry, main.account, { id: newId(), ...set })
const entry = (set: Row) => ({
    id: newId(),
    book: main.book,
    date: '2030-05-10',
    doc_type: 'journal',
    origin: 'manual',
    ...set,
})

test.each<[string, () => Write[], object]>([
    [
        'a new line on an entry of another book',
        () => [statement(), insert(LINES, line({ entry: second.entry }))],
        // The entry of the other book was not stated
        otherBook,
    ],
    [
        'a new line on an account of another book',
        () => [statement(), insert(LINES, line({ account: second.account }))],
        otherBook,
    ],
    [
        'a new line of another book on this entry',
        () => [statement(), insert(LINES, line({ book: second.book }))],
        otherBook,
    ],
    [
        'a line that takes an account of another book',
        () => [statement(), update(LINES, main.line, { account: second.account })],
        otherBook,
    ],
    [
        'a line that moves to another book',
        () => [statement(), update(LINES, main.line, { book: second.book })],
        fixed,
    ],
    [
        'an entry that moves to another book',
        () => [update(ENTRIES, main.entry, { seen: revision, book: second.book })],
        fixed,
    ],
    [
        'a correction of an entry of another book',
        () => [insert(ENTRIES, entry({ replaces: second.posted }))],
        otherBook,
    ],
])('%s is refused', async (name, writes, refusal) => {
    revision = Number((await server.records.get(ENTRIES, main.entry))?.revision)
    // The entry of the other book is stated too, so that only the link can refuse the line on it
    const stated =
        name === 'a new line on an entry of another book'
            ? [update(ENTRIES, second.entry, { seen: 0 })]
            : []
    const before = await Promise.all([
        server.records.get(ENTRIES, main.entry),
        server.records.get(LINES, main.line),
    ])

    await expect(
        connection.write([...stated, ...writes()], { jsonFields: new Set() })
    ).rejects.toMatchObject(refusal)

    expect(
        await Promise.all([
            server.records.get(ENTRIES, main.entry),
            server.records.get(LINES, main.line),
        ])
    ).toEqual(before)
})

test('the same writes with rows of one book pass', async () => {
    revision = Number((await server.records.get(ENTRIES, main.entry))?.revision)
    await connection.write(
        [
            statement(),
            insert(LINES, line({})),
            update(LINES, main.line, { account: main.account }),
            insert(ENTRIES, entry({ replaces: main.posted })),
        ],
        { jsonFields: new Set() }
    )
})
