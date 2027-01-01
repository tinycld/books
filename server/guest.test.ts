// A guest in books. With no level set, a membership of a book is the grant. A guest is never an admin of a book or of
// Books, with each level. `access.test.ts` has each write and `ledger-access.test.ts` each function

import { connect, newId, type Row } from '@ferrobase/client'
import {
    type Client,
    insert,
    remove,
    rows,
    type SignedInClient,
    settleJobs,
    startCoreServer,
    startWithJobs,
    type TestServer,
    testClients,
    untilPasses,
    update,
} from '@tinycld/core/server-test-helpers'
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest'
import { type BookSlug, OWNER, TEST_ENV } from './test-books'
import { accountRow, lineRow } from './test-ledger'

const BOOKS = 'books/books'
const MEMBERS = 'books/book_members'
const ADMINS = 'books/admins'
const ACCESS = 'books/book_access'
const SETTINGS = 'books/settings'
const LEVELS = 'core/org_pkg_access'

const guestOfBook = { code: 'rejected', reason: 'book_guest_admin', field: 'role' }
const guestOfBooks = { code: 'rejected', reason: 'books_guest_admin', field: 'user' }
const noBook = { code: 'rejected', reason: 'book_no_access' }
const refused = (error: { code?: string; reason?: string }) =>
    ['rule_denied', 'not_found'].includes(error.code ?? '') || error.reason !== undefined

let server: TestServer
let clients: ReturnType<typeof testClients>
let owner: Client
const books = new Map<BookSlug, string>()

const bookId = (slug: BookSlug) => books.get(slug) ?? ''

async function signedInOwner(): Promise<Client> {
    const { id, token } = await server.signInAs(OWNER)
    const url = `${server.url.replace(/^http/, 'ws')}/ws`
    const connection = connect({ url, auth: () => token })
    await vi.waitFor(() => expect(connection.status()).toBe('open'), { timeout: 5_000 })
    return { id, connection }
}

beforeAll(async () => {
    server = await startWithJobs(() => startCoreServer(TEST_ENV))
    clients = testClients(server)
    owner = await signedInOwner()
    for (const row of await rows(owner, BOOKS)) books.set(row.slug as BookSlug, String(row.id))
    await settleJobs(server)
})

afterAll(async () => {
    clients?.close()
    owner?.connection.close()
    await server?.stop()
})

/** The level of the user in each book, and whether the row names an admin, as the owner sees the rows. */
async function accessOf(user: { id: string }) {
    const mine = (await rows(owner, ACCESS)).filter(row => row.user === user.id)
    return Object.fromEntries(
        [...books].flatMap(([slug, id]) => {
            const row = mine.find(found => found.book === id)
            if (!row) return []
            const { level, is_admin, is_books_admin, source } = row
            return [[slug, { level, is_admin, is_books_admin, source }]]
        })
    )
}

const levelsOf = async (user: { id: string }) =>
    Object.fromEntries(Object.entries(await accessOf(user)).map(([slug, row]) => [slug, row.level]))

const hasLevels = (user: { id: string }, levels: Record<string, string>) =>
    untilPasses(async () => expect(await levelsOf(user)).toEqual(levels))

const memberRow = (user: { id: string }, slug: BookSlug, role: string) => ({
    id: newId(),
    book: bookId(slug),
    user: user.id,
    role,
})
const join = (user: { id: string }, slug: BookSlug, role: string) =>
    insert(owner, MEMBERS, memberRow(user, slug, role))
const grant = (user: { id: string }, access: string) =>
    insert(owner, LEVELS, { id: newId(), user: user.id, pkg: 'books', access })
const makeBooksAdmin = (user: { id: string }) =>
    insert(owner, ADMINS, { id: newId(), user: user.id })

async function setRole(user: { id: string }, role: 'member' | 'guest') {
    const admin = await server.signInAs(OWNER)
    const answer = await admin.fetch(`/api/auth/admin/users/${user.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ role }),
    })
    expect(answer.status).toBe(200)
}

const settingsOf = async (slug: BookSlug) =>
    String((await rows(owner, SETTINGS)).find(row => row.book === bookId(slug))?.id)

/** The slugs of the books whose settings the user reads. */
const readable = async (user: SignedInClient) => {
    const seen = new Set((await rows(user, SETTINGS)).map(row => row.book))
    return [...books].filter(([, id]) => seen.has(id)).map(([slug]) => slug)
}

const newBook = (by: Client, id = newId()) =>
    by.connection.call('books.createBook', {
        id,
        name: `Book ${id}`,
        slug: id.toLowerCase(),
        defaultLevel: 'none',
    })

// A change of a role ends the socket of the person. A write waits for the next one, and a call does not: it fails with
// `offline` until then. The id makes a second call of `createBook` safe
const answeredNewBook = (by: Client, want: object) => {
    const id = newId()
    return untilPasses(async () => {
        const answer = await newBook(by, id).catch((error: unknown) => error)
        expect(answer).toMatchObject(want)
    })
}

async function newMember() {
    const member = await clients.signIn('member')
    await hasLevels(member, { main: 'bookkeeper' })
    return member
}

describe('a guest with no level', () => {
    test('has only the books of the memberships, and loses each with it', async () => {
        const guest = await clients.signIn('guest')
        await settleJobs(server)
        expect(await levelsOf(guest)).toEqual({})
        const row = await join(guest, 'second', 'bookkeeper')
        await hasLevels(guest, { second: 'bookkeeper' })
        expect(await readable(guest)).toEqual(['second'])
        await update(owner, MEMBERS, row.id, { role: 'read_only' })
        await hasLevels(guest, { second: 'read_only' })
        await remove(owner, MEMBERS, row.id)
        await hasLevels(guest, {})
        expect(await readable(guest)).toEqual([])
    })

    test('gets the default levels with the level full, and loses them with that row', async () => {
        const guest = await clients.signIn('guest')
        await join(guest, 'second', 'read_only')
        const level = await grant(guest, 'full')
        await hasLevels(guest, { main: 'bookkeeper', second: 'read_only' })
        await update(owner, LEVELS, level.id, { access: 'none' })
        await hasLevels(guest, {})
        await remove(owner, LEVELS, level.id)
        await hasLevels(guest, { second: 'read_only' })
    })

    test('gets nothing from the default level of a book that changes', async () => {
        const guest = await clients.signIn('guest')
        const control = await newMember()
        await join(guest, 'second', 'read_only')
        try {
            await update(owner, BOOKS, bookId('third'), { default_level: 'bookkeeper' })
            await settleJobs(server)
            await hasLevels(control, { main: 'bookkeeper', third: 'bookkeeper' })
            expect(await levelsOf(guest)).toEqual({ second: 'read_only' })
        } finally {
            await update(owner, BOOKS, bookId('third'), { default_level: 'none' })
            await settleJobs(server)
        }
    })

    test('reads the own membership of a book, and no other', async () => {
        const guest = await clients.signIn('guest')
        const row = await join(guest, 'second', 'bookkeeper')
        await join(await newMember(), 'second', 'read_only')
        expect((await rows(guest, MEMBERS)).map(found => found.id)).toEqual([row.id])
    })
})

describe('a bookkeeper who is a guest with no level', () => {
    const ENTRIES = 'books/journal_entries'

    const bankAccount = () => {
        const name = `Bank ${newId()}`
        const row = accountRow(bookId('second'), { name, type: 'bank', detail_type: 'checking' })
        return server.records.create('books/accounts', row)
    }

    /** A draft with two lines, saved and posted by the client of the person. */
    async function post(by: Client, [debit, credit]: string[], set: Record<string, string>) {
        const book = bookId('second')
        const id = newId()
        const lines = [
            lineRow(book, id, credit as string, { debit: 0, credit: 500, position: 1 }),
            lineRow(book, id, debit as string, { debit: 500, credit: 0, position: 2 }),
        ]
        const row = { id, book, date: '2030-05-10', doc_type: 'journal', origin: 'manual', ...set }
        await by.connection.write(
            [
                { op: 'insert', collection: ENTRIES, row },
                ...lines.map(line => ({
                    op: 'insert' as const,
                    collection: 'books/journal_lines',
                    row: line,
                })),
            ],
            { jsonFields: new Set() }
        )
        const stored = await server.records.get(ENTRIES, id)
        await by.connection.call('books.postEntry', { id, revision: Number(stored?.revision) })
        return server.records.get(ENTRIES, id)
    }

    test('posts the opening balances and a transfer', async () => {
        const guest = await clients.signIn('guest')
        await join(guest, 'second', 'bookkeeper')
        await hasLevels(guest, { second: 'bookkeeper' })
        const bank = (await bankAccount()).id
        const savings = (await bankAccount()).id
        const { account: equity } = (await guest.connection.call('books.openingEquityAccount', {
            book: bookId('second'),
        })) as { account: string }

        const opening = await post(guest, [bank, equity], { origin: 'opening_balance' })
        expect(opening).toMatchObject({ status: 'posted', posted_by: guest.id })
        const transfer = await post(guest, [savings, bank], { doc_type: 'transfer' })
        expect(transfer).toMatchObject({ status: 'posted', posted_by: guest.id, number: 'TR-1' })
    })
})

describe('the Books admins', () => {
    test('a guest reads no row of the list, and a member does', async () => {
        const admin = await newMember()
        await makeBooksAdmin(admin)
        const guest = await clients.signIn('guest')
        await join(guest, 'second', 'bookkeeper')
        await hasLevels(guest, { second: 'bookkeeper' })
        expect(await rows(guest, ADMINS)).toEqual([])
        expect(await rows(await newMember(), ADMINS)).not.toEqual([])
    })

    test('a guest is not added to the list, also not with an update', async () => {
        const guest = await clients.signIn('guest')
        await expect(makeBooksAdmin(guest)).rejects.toMatchObject(guestOfBooks)
        const row = await makeBooksAdmin(await newMember())
        await expect(update(owner, ADMINS, row.id, { user: guest.id })).rejects.toMatchObject(
            guestOfBooks
        )
        await update(owner, ADMINS, row.id, { user: (await newMember()).id })
    })

    test('a guest is not made the admin of a book, also not with an update', async () => {
        const guest = await clients.signIn('guest')
        await expect(join(guest, 'second', 'admin')).rejects.toMatchObject(guestOfBook)
        const row = await join(guest, 'second', 'bookkeeper')
        await expect(update(owner, MEMBERS, row.id, { role: 'admin' })).rejects.toMatchObject(
            guestOfBook
        )
        await join(await newMember(), 'second', 'admin')
    })
})

// The rows stay when the person becomes a guest: they have no effect, and the right comes back with the role
describe('a member who becomes a guest', () => {
    const rights = { level: 'admin', is_admin: true, is_books_admin: true }
    const capped = { level: 'bookkeeper', is_admin: false, is_books_admin: false }

    test('is no Books admin, also with the level full', async () => {
        const user = await newMember()
        await makeBooksAdmin(user)
        expect(await accessOf(user)).toMatchObject({ main: rights })
        await setRole(user, 'guest')
        await grant(user, 'full')
        await hasLevels(user, { main: 'bookkeeper' })
        expect(await accessOf(user)).toMatchObject({ main: capped })
        await answeredNewBook(user, noBook)
        await expect(update(user, BOOKS, bookId('main'), { name: 'Mine' })).rejects.toSatisfy(
            refused
        )
        await setRole(user, 'member')
        await untilPasses(async () => expect(await accessOf(user)).toMatchObject({ main: rights }))
        await answeredNewBook(user, { id: expect.any(String) })
    })

    test('is no admin of the book of the membership, also with the level full', async () => {
        const user = await newMember()
        await join(user, 'second', 'admin')
        const settings = await settingsOf('second')
        await update(user, SETTINGS, settings, { phone: '1' })
        await setRole(user, 'guest')
        // With no level: the membership alone
        await hasLevels(user, { second: 'bookkeeper' })
        await expect(update(user, SETTINGS, settings, { phone: '2' })).rejects.toSatisfy(refused)
        await grant(user, 'full')
        await hasLevels(user, { main: 'bookkeeper', second: 'bookkeeper' })
        expect(await accessOf(user)).toMatchObject({ second: capped })
        await expect(update(user, SETTINGS, settings, { phone: '3' })).rejects.toSatisfy(refused)
        await setRole(user, 'member')
        await hasLevels(user, { main: 'bookkeeper', second: 'admin' })
        await update(user, SETTINGS, settings, { phone: '4' })
    })

    // A change of a role reaches the rows only after its commit. The row of the level is written with no hook, so the
    // rows stay as they were, and only the live check refuses
    test('is refused by the live check before the rows follow', async () => {
        const user = await newMember()
        await makeBooksAdmin(user)
        await join(user, 'second', 'admin')
        const settings = await settingsOf('second')
        const row = (await rows(owner, ACCESS)).find(
            found => found.user === user.id && found.book === bookId('second')
        ) as Row
        await setRole(user, 'guest')
        // Only the `after` hook of the role writes this, and it must be done before the old row goes back
        await hasLevels(user, { second: 'bookkeeper' })
        await grant(user, 'full')
        await hasLevels(user, { main: 'bookkeeper', second: 'bookkeeper' })
        // The old row of the access, as before the rows followed
        const now = (await rows(owner, ACCESS)).find(
            found => found.user === user.id && found.book === bookId('second')
        ) as Row
        await server.records.update(ACCESS, String(now.id), {
            level: row.level,
            can_write: row.can_write,
            is_admin: row.is_admin,
            is_books_admin: row.is_books_admin,
            source: row.source,
        })
        await expect(update(user, SETTINGS, settings, { phone: '5' })).rejects.toMatchObject(noBook)
        await expect(update(user, BOOKS, bookId('second'), { name: 'Mine' })).rejects.toMatchObject(
            noBook
        )
        await answeredNewBook(user, noBook)
        await server.cron.run('books', 'books.access')
        await settleJobs(server)
    })
})
