import { connect, newId, type Row } from '@ferrobase/client'
import {
    type Client,
    insert,
    rows,
    startCoreServer,
    type TestServer,
    untilPasses,
} from '@tinycld/core/server-test-helpers'
import { afterAll, beforeAll, expect, test, vi } from 'vitest'
import { emailOf, OWNER, type PersonName, TEST_ENV } from './test-books'

const ADMINS = 'books/admins'
const MEMBERS = 'books/book_members'
const ACCESS = 'books/book_access'
const OVERRIDES = 'books/close_overrides'

let server: TestServer
let owner: Client
const books = new Map<string, string>()
/** The leaver of the first test. A deleted user has no address, so `idOf` cannot find the person again. */
let first = ''

beforeAll(async () => {
    server = await startCoreServer(TEST_ENV)
    const { id, token } = await server.signInAs(OWNER)
    const url = `${server.url.replace(/^http/, 'ws')}/ws`
    owner = { id, connection: connect({ url, auth: () => token }) }
    await vi.waitFor(() => expect(owner.connection.status()).toBe('open'), { timeout: 5_000 })
    for (const row of await rows(owner, 'books/books')) books.set(String(row.slug), String(row.id))
})

afterAll(async () => {
    owner?.connection.close()
    await server?.stop()
})

async function idOf(name: PersonName) {
    return (await server.signInAs(emailOf(name))).id
}

const ofUser = async (address: string, user: string) =>
    (await rows(owner, address)).filter(row => row.user === user)

async function askToRemove(id: string, query = '') {
    const admin = await server.signInAs(OWNER)
    return admin.fetch(`/api/auth/admin/users/${id}${query}`, {
        method: 'DELETE',
        headers: { 'content-type': 'application/json' },
        body: '{}',
    })
}

async function removeUser(id: string) {
    const answer = await askToRemove(id)
    expect(answer.status).toBe(200)
    return answer.json()
}

async function override(user: string, slug: string, expires_at: number) {
    const row = {
        id: newId(),
        book: String(books.get(slug)),
        user,
        reason: 'A late bill',
        expires_at,
    }
    await insert(owner, OVERRIDES, row)
    return row.id
}

test('the leaver loses the access, open overrides end now and stay with the name', async () => {
    const leaver = await idOf('leaver')
    first = leaver
    const stayer = await idOf('manager')
    await insert(owner, ADMINS, { id: newId(), user: leaver })
    await insert(owner, MEMBERS, {
        id: newId(),
        book: String(books.get('second')),
        user: leaver,
        role: 'read_only',
    })
    const until = Date.now() + 3_600_000
    const open = await override(leaver, 'main', until)
    const other = await override(stayer, 'main', until)
    const before = Date.now()

    const answer = await removeUser(leaver)

    expect(answer.packages.books).toEqual({
        booksAdminRights: 1,
        bookMemberships: 2,
        closeOverridesEnded: 1,
    })
    expect(await ofUser(ADMINS, leaver)).toEqual([])
    expect(await ofUser(MEMBERS, leaver)).toEqual([])
    // An `after` hook removes these rows, after the delete
    await untilPasses(async () => expect(await ofUser(ACCESS, leaver)).toEqual([]))
    const found = new Map((await rows(owner, OVERRIDES)).map((row: Row) => [row.id, row] as const))
    expect(found.get(open)).toMatchObject({ user: leaver, reason: 'A late bill' })
    expect(Number(found.get(open)?.expires_at)).toBeGreaterThanOrEqual(before)
    expect(Number(found.get(open)?.expires_at)).toBeLessThanOrEqual(Date.now())
    // Of the others nothing changes
    expect(found.get(other)?.expires_at).toBe(until)
    expect(await ofUser(MEMBERS, stayer)).not.toEqual([])
})

const entriesOf = async (user: string) =>
    (await rows(owner, 'core/audit_logs')).filter(
        entry => entry.resource_type === 'users' && entry.resource_id === user
    )

test('the log has one entry for the leaver', async () => {
    const entries = await entriesOf(first)
    expect(entries).toHaveLength(1)
    expect(entries[0]).toMatchObject({
        verb: 'books.access_removed',
        actor: owner.id,
        metadata: {
            booksAdminRights: 1,
            bookMemberships: 2,
            books: expect.arrayContaining([books.get('main'), books.get('second')]),
            closeOverridesEnded: 1,
        },
    })
})

test('a guest cannot be the new owner', async () => {
    const leaver = await idOf('other')
    const guest = await idOf('guest')
    const answer = await askToRemove(leaver, `?transferTo=${guest}`)
    expect(answer.status).toBe(409)
    expect(await answer.text()).toContain('offboard_guest_heir')
    expect(await ofUser(MEMBERS, leaver)).not.toEqual([])
    expect(await ofUser(MEMBERS, guest)).toEqual([])
})

test('a person with no access to take leaves no entry', async () => {
    const leaver = await idOf('guest')
    const answer = await removeUser(leaver)
    expect(answer.packages.books).toEqual({
        booksAdminRights: 0,
        bookMemberships: 0,
        closeOverridesEnded: 0,
    })
    expect(await entriesOf(leaver)).toEqual([])
})

test('the entry names at most 50 books', async () => {
    const leaver = await idOf('reader')
    for (let count = 0; count < 50; count += 1) {
        const book = newId()
        await server.records.create('books/books', {
            id: book,
            name: 'More',
            slug: `more-${count}`,
            default_level: 'none',
        })
        await server.records.create(MEMBERS, { book, user: leaver, role: 'read_only' })
    }
    await removeUser(leaver)
    const [entry] = await entriesOf(leaver)
    const metadata = entry?.metadata as { bookMemberships: number; books: string[] }
    expect(metadata.bookMemberships).toBe(51)
    expect(metadata.books).toHaveLength(50)
})
