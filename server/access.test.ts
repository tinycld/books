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
import { BOOKS_OF_TEST, type BookSlug, OWNER, TEST_ENV } from './test-books'

const BOOKS = 'books/books'
const MEMBERS = 'books/book_members'
const ADMINS = 'books/admins'
const ACCESS = 'books/book_access'
const SETTINGS = 'books/settings'
const LEVELS = 'core/org_pkg_access'

const noAccess = { code: 'rejected', reason: 'book_no_access' }
const readOnlyBook = { code: 'rejected', reason: 'book_read_only' }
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

/** The access row of the user in each book, as its owner sees it. */
async function accessOf(user: { id: string }): Promise<Record<string, Row>> {
    const mine = (await rows(owner, ACCESS)).filter(row => row.user === user.id)
    return Object.fromEntries(
        BOOKS_OF_TEST.flatMap(({ slug }) => {
            const row = mine.find(found => found.book === bookId(slug))
            return row ? [[slug, row]] : []
        })
    )
}

const levelsOf = async (user: { id: string }) =>
    Object.fromEntries(Object.entries(await accessOf(user)).map(([slug, row]) => [slug, row.level]))

/** Waits for the rows of a new user, which an `after` hook writes. */
const hasLevels = (user: { id: string }, levels: Record<string, string>) =>
    untilPasses(async () => expect(await levelsOf(user)).toEqual(levels))

/** A new member, who has the default level of `main`. */
async function newMember() {
    const member = await clients.signIn('member')
    await hasLevels(member, { main: 'bookkeeper', third: 'read_only' })
    return member
}

const join = (user: { id: string }, slug: BookSlug, role: string) =>
    insert(owner, MEMBERS, { id: newId(), book: bookId(slug), user: user.id, role })

const grant = (user: { id: string }, access: string) =>
    insert(owner, LEVELS, { id: newId(), user: user.id, pkg: 'books', access })

const makeBooksAdmin = (user: { id: string }) =>
    insert(owner, ADMINS, { id: newId(), user: user.id })

async function setUser(user: { id: string }, set: Record<string, unknown>) {
    const admin = await server.signInAs(OWNER)
    const answer = await admin.fetch(`/api/auth/admin/users/${user.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(set),
    })
    expect(answer.status).toBe(200)
}

const settingsOf = async (slug: BookSlug) =>
    String((await rows(owner, SETTINGS)).find(row => row.book === bookId(slug))?.id)

beforeAll(async () => {
    server = await startWithJobs(() => startCoreServer(TEST_ENV))
    clients = testClients(server)
    owner = await signedInOwner()
    const found = await rows(owner, BOOKS)
    for (const { slug } of BOOKS_OF_TEST) {
        books.set(slug, found.find(row => row.slug === slug)?.id as string)
    }
    // A default level that no book of the seed has
    await update(owner, BOOKS, bookId('third'), { default_level: 'read_only' })
    await settleJobs(server)
})

afterAll(async () => {
    clients?.close()
    owner?.connection.close()
    await server?.stop()
})

describe('the rows of the table of levels', () => {
    interface Case {
        name: string
        role: 'member' | 'guest'
        level?: 'none' | 'readonly' | 'full'
        booksAdmin?: true
        member?: 'read_only' | 'bookkeeper' | 'admin'
        book: BookSlug
        want: string | undefined
    }
    const cases: Case[] = [
        {
            name: 'books admin in a private book',
            role: 'member',
            booksAdmin: true,
            book: 'second',
            want: 'admin',
        },
        { name: 'member, open book', role: 'member', book: 'main', want: 'bookkeeper' },
        { name: 'member, private book', role: 'member', book: 'second', want: undefined },
        {
            name: 'member, private book, read_only row',
            role: 'member',
            member: 'read_only',
            book: 'second',
            want: 'read_only',
        },
        {
            name: 'member, read-only book, admin row',
            role: 'member',
            member: 'admin',
            book: 'third',
            want: 'admin',
        },
        {
            name: 'core readonly, admin row, capped',
            role: 'member',
            level: 'readonly',
            member: 'admin',
            book: 'second',
            want: 'read_only',
        },
        {
            name: 'core readonly, private book, no row',
            role: 'member',
            level: 'readonly',
            book: 'second',
            want: undefined,
        },
        {
            name: 'core readonly, books admin, private book, no row',
            role: 'member',
            level: 'readonly',
            booksAdmin: true,
            book: 'second',
            want: undefined,
        },
        {
            name: 'core none, admin row',
            role: 'member',
            level: 'none',
            member: 'admin',
            book: 'main',
            want: undefined,
        },
        { name: 'guest, open book, no core grant', role: 'guest', book: 'main', want: undefined },
        {
            name: 'guest with a core grant',
            role: 'guest',
            level: 'full',
            book: 'main',
            want: 'bookkeeper',
        },
    ]

    test.each(cases)('$name', async ({ role, level, booksAdmin, member, book, want }) => {
        const user = role === 'member' ? await newMember() : await clients.signIn('guest')
        // Each of these writes has the rows in it
        if (level) await grant(user, level)
        if (booksAdmin) await makeBooksAdmin(user)
        if (member) await join(user, book, member)
        expect((await levelsOf(user))[book]).toBe(want)
    })

    test('an owner and an admin are admin of each book', async () => {
        const levels = { main: 'admin', second: 'admin', third: 'admin' }
        expect(await levelsOf(owner)).toEqual(levels)
        const admin = await clients.signIn('admin')
        await hasLevels(admin, levels)
    })
})

describe('the rows follow their sources', () => {
    const readable = async (user: SignedInClient) =>
        (await rows(user, SETTINGS)).map(row => row.book).sort()

    test('a new member of a book gets the row in the same write', async () => {
        const user = await newMember()
        const row = await join(user, 'second', 'bookkeeper')
        expect(await readable(user)).toContain(bookId('second'))
        await update(owner, MEMBERS, row.id, { role: 'read_only' })
        expect((await levelsOf(user)).second).toBe('read_only')
        await remove(owner, MEMBERS, row.id)
        expect(await readable(user)).not.toContain(bookId('second'))
    })

    test('a change of the package access changes the rows in the same write', async () => {
        const user = await newMember()
        const row = await grant(user, 'none')
        expect(await rows(user, SETTINGS)).toEqual([])
        await update(owner, LEVELS, row.id, { access: 'readonly' })
        expect(await levelsOf(user)).toEqual({ main: 'read_only', third: 'read_only' })
        await remove(owner, LEVELS, row.id)
        expect((await levelsOf(user)).main).toBe('bookkeeper')
    })

    test('a books admin gets and loses the row in the same write', async () => {
        const user = await newMember()
        const row = await makeBooksAdmin(user)
        expect(await accessOf(user)).toMatchObject({
            second: { level: 'admin', is_books_admin: true },
        })
        await remove(owner, ADMINS, row.id)
        expect(await accessOf(user)).not.toHaveProperty('second')
    })

    test('a member who becomes a guest loses the rows, and writes nothing before that', async () => {
        const user = await newMember()
        await join(user, 'main', 'admin')
        const settings = await settingsOf('main')
        await setUser(user, { role: 'guest' })
        await expect(update(user, SETTINGS, settings, { phone: '1' })).rejects.toSatisfy(refused)
        await untilPasses(async () => expect(await rows(user, SETTINGS)).toEqual([]))
        expect(await rows(user, ACCESS)).toEqual([])
    })

    test('a disabled user and a removed user have no row', async () => {
        const disabled = await newMember()
        const removed = await newMember()
        await setUser(disabled, { disabled: true })
        const admin = await server.signInAs(OWNER)
        const answer = await admin.fetch(`/api/auth/admin/users/${removed.id}`, {
            method: 'DELETE',
            headers: { 'content-type': 'application/json' },
            body: '{}',
        })
        expect(answer.status).toBe(200)
        await hasLevels(disabled, {})
        await hasLevels(removed, {})
    })

    test('an archived book is read-only for its admin, and an admin of the package takes it back', async () => {
        const user = await newMember()
        await join(user, 'second', 'admin')
        const settings = await settingsOf('second')
        await update(owner, BOOKS, bookId('second'), { archived: true })
        await settleJobs(server)
        await hasLevels(user, { main: 'bookkeeper', second: 'read_only', third: 'read_only' })
        expect(await accessOf(user)).toMatchObject({
            second: { can_write: false, is_admin: true },
        })
        await expect(update(user, SETTINGS, settings, { phone: '1' })).rejects.toSatisfy(refused)
        await update(owner, BOOKS, bookId('second'), { archived: false })
        await settleJobs(server)
        await untilPasses(async () => expect((await levelsOf(user)).second).toBe('admin'))
    })
})

// The rules read `book_access`, which changes at the end of a write. So a write that takes the right away and uses it
// in one batch passes the rules with the old row, as a write after a change of a role does before the rows follow
describe('a write reads the live rows', () => {
    test('a member row that the same write removes gives no admin', async () => {
        const user = await newMember()
        const member = await join(user, 'main', 'admin')
        const settings = await settingsOf('main')
        await expect(
            user.connection.write([
                { op: 'delete', collection: MEMBERS, id: member.id },
                { op: 'update', collection: SETTINGS, id: settings, set: { phone: '1' } },
            ])
        ).rejects.toMatchObject(noAccess)
    })

    test('a books admin row that the same write removes changes no book', async () => {
        const user = await newMember()
        const row = await makeBooksAdmin(user)
        await expect(
            user.connection.write([
                { op: 'delete', collection: ADMINS, id: row.id },
                { op: 'update', collection: BOOKS, id: bookId('main'), set: { name: 'Mine' } },
            ])
        ).rejects.toMatchObject(noAccess)
    })

    test('a book that the same write archives takes no write of its settings', async () => {
        const user = await newMember()
        await makeBooksAdmin(user)
        const settings = await settingsOf('third')
        await expect(
            user.connection.write([
                { op: 'update', collection: BOOKS, id: bookId('third'), set: { archived: true } },
                { op: 'update', collection: SETTINGS, id: settings, set: { phone: '1' } },
            ])
        ).rejects.toMatchObject(readOnlyBook)
    })
})

test('a second run of the rebuild changes no row', async () => {
    await settleJobs(server)
    const before = await rows(owner, ACCESS)
    await server.cron.run('books', 'books.access')
    await settleJobs(server)
    const after = await rows(owner, ACCESS)
    const inOrder = (found: Row[]) =>
        [...found].sort((a, b) => String(a.id).localeCompare(String(b.id)))
    expect(inOrder(after)).toEqual(inOrder(before))
})
