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

async function removeUser(id: string, query = '') {
    const admin = await server.signInAs(OWNER)
    const answer = await admin.fetch(`/api/auth/admin/users/${id}${query}`, {
        method: 'DELETE',
        headers: { 'content-type': 'application/json' },
        body: '{}',
    })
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

test('a guest can be the new owner', async () => {
    const leaver = await idOf('other')
    const guest = await idOf('guest')
    await removeUser(leaver, `?transferTo=${guest}`)
    expect(await ofUser(MEMBERS, leaver)).toEqual([])
    expect(await ofUser(MEMBERS, guest)).toEqual([])
})
