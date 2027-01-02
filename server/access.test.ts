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
import schema from '../schema'
import { staleAccess } from '../tests/stale-access'
import { BOOKS_OF_TEST, type BookSlug, OWNER, TEST_ENV } from './test-books'
import { accountRow, entryRow, lineRow } from './test-ledger'
import {
    agencyRow,
    bundleItemRow,
    componentRow,
    liabilityAccount,
    ownRateRow,
    productRow,
    serviceRow,
    writeGroup,
    writeMasters,
} from './test-masters'

const ACCOUNTS = 'books/accounts'
const ENTRIES = 'books/journal_entries'
const LINES = 'books/journal_lines'
const BOOKS = 'books/books'
const MEMBERS = 'books/book_members'
const ADMINS = 'books/admins'
const ACCESS = 'books/book_access'
const SETTINGS = 'books/settings'
const LEVELS = 'core/org_pkg_access'
const SEQUENCES = 'books/doc_sequences'
const OVERRIDES = 'books/close_overrides'

const noAccess = { code: 'rejected', reason: 'book_no_access' }
const readOnlyBook = { code: 'rejected', reason: 'book_read_only' }
const refused = (error: { code?: string; reason?: string }) =>
    ['rule_denied', 'not_found'].includes(error.code ?? '') || error.reason !== undefined

let server: TestServer
let clients: ReturnType<typeof testClients>
let owner: Client
const books = new Map<BookSlug, string>()

const bookId = (slug: BookSlug) => books.get(slug) ?? ''

async function signedInOwner(of: TestServer = server): Promise<Client> {
    const { id, token } = await of.signInAs(OWNER)
    const url = `${of.url.replace(/^http/, 'ws')}/ws`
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

    test('a member who becomes a guest keeps only the memberships, and no admin right', async () => {
        const user = await newMember()
        await join(user, 'main', 'admin')
        const settings = await settingsOf('main')
        await setUser(user, { role: 'guest' })
        await expect(update(user, SETTINGS, settings, { phone: '1' })).rejects.toSatisfy(refused)
        // `third` came from its default level
        await hasLevels(user, { main: 'bookkeeper' })
        expect(await readable(user)).toEqual([bookId('main')])
    })

    test('a disabled user and a removed user have no row', async () => {
        const disabled = await newMember()
        const removed = await newMember()
        // The server ends the sessions of these users, and an open connection prints that as an error
        disabled.connection.close()
        removed.connection.close()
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

const otherMemberRow = async () => join(await newMember(), 'main', 'read_only')
const otherAdminRow = async () => makeBooksAdmin(await newMember())
const overrideRow = async () => ({
    id: newId(),
    book: bookId('main'),
    user: (await newMember()).id,
    reason: 'A late bill',
    expires_at: Date.now() + 3_600_000,
})

type Write = Parameters<Client['connection']['write']>[0][number]
interface LiveCase {
    /** The right that the write needs: a row of `book_members` or of `admins` gives it */
    needs: 'admin of the book' | 'admin of the second book' | 'admin of books'
    write: () => Promise<Write>
}

// An account of the book `second`, which gives no one the right by its default level
const newAccount = () =>
    accountRow(bookId('second'), {
        id: newId(),
        name: `A ${newId()}`,
        type: 'bank',
        detail_type: 'checking',
    })
const clientAccount = () => {
    const { id, book, name, type, detail_type } = newAccount()
    return { id, book, name, type, detail_type }
}
const otherAccountRow = () => server.records.create(ACCOUNTS, newAccount())

/** One write for each collection and operation that a rule of the schema permits to a user. */
const WRITES: Record<string, LiveCase> = {
    'books/books update': {
        needs: 'admin of books',
        write: async () => ({
            op: 'update',
            collection: BOOKS,
            id: bookId('main'),
            set: { name: 'Mine' },
        }),
    },
    'books/admins create': {
        needs: 'admin of books',
        write: async () => ({
            op: 'insert',
            collection: ADMINS,
            row: { id: newId(), user: (await newMember()).id },
        }),
    },
    'books/admins update': {
        needs: 'admin of books',
        write: async () => {
            const { id } = await otherAdminRow()
            const user = (await newMember()).id
            return { op: 'update', collection: ADMINS, id, set: { user } }
        },
    },
    'books/admins delete': {
        needs: 'admin of books',
        write: async () => ({
            op: 'delete',
            collection: ADMINS,
            id: (await otherAdminRow()).id,
        }),
    },
    'books/accounts create': {
        needs: 'admin of the second book',
        write: async () => ({ op: 'insert', collection: ACCOUNTS, row: clientAccount() }),
    },
    'books/accounts update': {
        needs: 'admin of the second book',
        write: async () => ({
            op: 'update',
            collection: ACCOUNTS,
            id: (await otherAccountRow()).id,
            set: { description: 'changed' },
        }),
    },
    'books/accounts delete': {
        needs: 'admin of the second book',
        write: async () => ({
            op: 'delete',
            collection: ACCOUNTS,
            id: (await otherAccountRow()).id,
        }),
    },
    'books/book_members create': {
        needs: 'admin of the book',
        write: async () => ({
            op: 'insert',
            collection: MEMBERS,
            row: {
                id: newId(),
                book: bookId('main'),
                user: (await newMember()).id,
                role: 'read_only',
            },
        }),
    },
    'books/book_members update': {
        needs: 'admin of the book',
        write: async () => ({
            op: 'update',
            collection: MEMBERS,
            id: (await otherMemberRow()).id,
            set: { role: 'admin' },
        }),
    },
    'books/book_members delete': {
        needs: 'admin of the book',
        write: async () => ({
            op: 'delete',
            collection: MEMBERS,
            id: (await otherMemberRow()).id,
        }),
    },
    'books/settings update': {
        needs: 'admin of the book',
        write: async () => ({
            op: 'update',
            collection: SETTINGS,
            id: await settingsOf('main'),
            set: { phone: '1' },
        }),
    },
    'books/doc_sequences update': {
        needs: 'admin of the book',
        write: async () => {
            const sequences = await rows(owner, SEQUENCES)
            const id = String(sequences.find(row => row.book === bookId('main'))?.id)
            return { op: 'update', collection: SEQUENCES, id, set: { prefix: 'X-' } }
        },
    },
    'books/close_overrides create': {
        needs: 'admin of the book',
        write: async () => ({
            op: 'insert',
            collection: OVERRIDES,
            row: await overrideRow(),
        }),
    },
    'books/close_overrides update': {
        needs: 'admin of the book',
        write: async () => {
            const { id } = await insert(owner, OVERRIDES, await overrideRow())
            return { op: 'update', collection: OVERRIDES, id, set: { expires_at: 1 } }
        },
    },
    'books/journal_entries create': {
        needs: 'admin of the second book',
        write: async () => ({ op: 'insert', collection: ENTRIES, row: clientEntry() }),
    },
    'books/journal_entries update': {
        needs: 'admin of the second book',
        write: async () => {
            const { id, revision } = await serverEntry()
            return { op: 'update', collection: ENTRIES, id, set: { seen: revision, memo: 'Mine' } }
        },
    },
    'books/journal_entries delete': {
        needs: 'admin of the second book',
        write: async () => ({ op: 'delete', collection: ENTRIES, id: (await serverEntry()).id }),
    },
    // The live check of the lines comes before the check of the statement, which these writes do not make
    'books/journal_lines create': {
        needs: 'admin of the second book',
        write: async () => {
            const { id, account } = await serverEntry()
            const row = lineRow(bookId('second'), id, account)
            return { op: 'insert', collection: LINES, row }
        },
    },
    'books/journal_lines update': {
        needs: 'admin of the second book',
        write: async () => {
            const { line } = await serverEntry()
            return { op: 'update', collection: LINES, id: line, set: { memo: 'Mine' } }
        },
    },
    'books/journal_lines delete': {
        needs: 'admin of the second book',
        write: async () => ({
            op: 'delete',
            collection: LINES,
            id: (await serverEntry()).line,
        }),
    },
    'books/customers create': partyCreate('customers'),
    'books/vendors create': partyCreate('vendors'),
    'books/party_contacts create': {
        needs: 'admin of the second book',
        write: async () => {
            const { id: customer } = (await writeMasters(server, bookId('second'))).customers
            const row = { id: newId(), book: bookId('second'), name: 'Ada', customer }
            return { op: 'insert', collection: 'books/party_contacts', row }
        },
    },
    'books/customers update': masterUpdate('customers', { notes: 'Changed' }),
    'books/vendors update': masterUpdate('vendors', { notes: 'Changed' }),
    'books/party_contacts update': masterUpdate('party_contacts', { role: 'Buyer' }),
    'books/customers delete': masterDelete('customers'),
    'books/vendors delete': masterDelete('vendors'),
    'books/party_contacts delete': masterDelete('party_contacts'),
    'books/products create': {
        needs: 'admin of the second book',
        write: async () => {
            const row = await serviceRow(server.records, bookId('second'))
            const { id, book, type, name, income_account } = { ...row, name: `N ${newId()}` }
            const client = { id, book, type, name, income_account }
            return { op: 'insert', collection: 'books/products', row: client }
        },
    },
    'books/bundle_items create': {
        needs: 'admin of the second book',
        write: async () => {
            const book = bookId('second')
            const add = (row: Row & { id: string }) => server.records.create('books/products', row)
            const bundle = await add(productRow(book, { type: 'bundle' }))
            const item = await add(await serviceRow(server.records, book))
            const row = bundleItemRow(book, bundle.id, item.id)
            return { op: 'insert', collection: 'books/bundle_items', row }
        },
    },
    'books/products update': masterUpdate('products', { sales_description: 'Changed' }),
    'books/bundle_items update': masterUpdate('bundle_items', { quantity: 3 }),
    'books/products delete': masterDelete('products'),
    'books/bundle_items delete': masterDelete('bundle_items'),
    'books/tax_agencies create': {
        needs: 'admin of the second book',
        write: async () => {
            const account = await liabilityAccount(server.records, bookId('second'))
            const row = { id: newId(), book: bookId('second'), name: `N ${newId()}`, account }
            return { op: 'insert', collection: 'books/tax_agencies', row }
        },
    },
    'books/tax_agencies update': {
        needs: 'admin of the second book',
        write: async () => {
            const book = bookId('second')
            const account = await liabilityAccount(server.records, book)
            const row = agencyRow(book, account)
            const { id } = await server.records.create('books/tax_agencies', row)
            const set = { inactive: true }
            return { op: 'update', collection: 'books/tax_agencies', id, set }
        },
    },
    'books/tax_rates create': {
        needs: 'admin of the second book',
        write: async () => {
            const book = bookId('second')
            const { name_key: _, ...row } = (await ownRateRow(server.records, book)) as Row & {
                id: string
            }
            return { op: 'insert', collection: 'books/tax_rates', row: row as Row & { id: string } }
        },
    },
    'books/tax_rates update': masterUpdate('tax_rates', { rate_ppm: 20_000 }),
    'books/tax_rates delete': masterDelete('tax_rates'),
    // A third rate for a group of two
    'books/tax_rate_components create': {
        needs: 'admin of the second book',
        write: async () => {
            const book = bookId('second')
            const rate = async () => {
                const row = await ownRateRow(server.records, book)
                return (await server.records.create('books/tax_rates', row)).id
            }
            const { group } = await writeGroup(server, book, [await rate(), await rate()])
            const row = componentRow(book, group.id, await rate(), 3)
            return { op: 'insert', collection: 'books/tax_rate_components', row }
        },
    },
    'books/tax_rate_components update': masterUpdate('tax_rate_components', { position: 9 }),
    'books/tax_rate_components delete': masterDelete('tax_rate_components'),
    // An agency with no rate: a rate holds its agency
    'books/tax_agencies delete': {
        needs: 'admin of the second book',
        write: async () => {
            const account = await liabilityAccount(server.records, bookId('second'))
            const row = agencyRow(bookId('second'), account)
            const { id } = await server.records.create('books/tax_agencies', row)
            return { op: 'delete', collection: 'books/tax_agencies', id }
        },
    },
}

/** A new customer or vendor in the second book, as a client writes it. */
function partyCreate(name: 'customers' | 'vendors'): LiveCase {
    return {
        needs: 'admin of the second book',
        write: async () => {
            const row = { id: newId(), book: bookId('second'), display_name: `N ${newId()}` }
            return { op: 'insert', collection: `books/${name}`, row }
        },
    }
}

/** A change of a row of the masters in the second book. */
function masterUpdate(
    name: keyof Awaited<ReturnType<typeof writeMasters>>,
    set: Record<string, string | number>
): LiveCase {
    return {
        needs: 'admin of the second book',
        write: async () => {
            const { id } = (await writeMasters(server, bookId('second')))[name]
            return { op: 'update', collection: `books/${name}`, id, set }
        },
    }
}

/** The delete of a row of the masters in the second book. A function, so that `WRITES` can call it above. */
function masterDelete(name: keyof Awaited<ReturnType<typeof writeMasters>>): LiveCase {
    return {
        needs: 'admin of the second book',
        write: async () => {
            const { id } = (await writeMasters(server, bookId('second')))[name]
            return { op: 'delete', collection: `books/${name}`, id }
        },
    }
}

const clientEntry = () => ({
    id: newId(),
    book: bookId('second'),
    date: '2030-05-10',
    doc_type: 'journal',
    origin: 'manual',
})

/** A draft with one line in the second book, which has no default level. */
async function serverEntry() {
    const book = bookId('second')
    const name = `Held ${newId()}`
    const account = await server.records.create(
        'books/accounts',
        accountRow(book, { name, name_key: `:${name}`, full_name: name })
    )
    const { id } = await server.records.create(ENTRIES, entryRow(book))
    const line = await server.records.create(LINES, lineRow(book, id, account.id))
    // As after a save that stated its revision, so that a write of a bookkeeper can pass
    const revision = Number((await server.records.get(ENTRIES, id))?.revision)
    await server.records.update(ENTRIES, id, { seen: revision })
    return { id, account: account.id, line: line.id, revision }
}

/** A new member with the right, and the write that takes the right away again. */
async function withRight(needs: LiveCase['needs']) {
    const user = await newMember()
    // An admin takes the own right away in the write. `second` gives no one the right by its default level
    const member = () => join(user, needs === 'admin of the book' ? 'main' : 'second', 'admin')
    const [collection, row] =
        needs === 'admin of books'
            ? [ADMINS, await makeBooksAdmin(user)]
            : [MEMBERS, await member()]
    const lose: Write = { op: 'delete', collection, id: row.id }
    return { user, lose }
}

// The writes have values that are no text, and the client must not refuse them
const sendWrites = (user: Client, writes: Write[]) =>
    user.connection.write(writes, { jsonFields: new Set(['expires_at']) })

// The rules read `book_access`, which changes at the end of a write. So a write that takes the right away and uses it
// in one batch passes the rules with the old row, as a write after a change of a role does before the rows follow
describe('a write reads the live rows', () => {
    // A new collection or a new rule for a write needs a case here, and the case passes only with a live check
    test('each write that a rule permits has a case', () => {
        const permitted = Object.entries(schema.compiled.collections).flatMap(([name, { rules }]) =>
            (['create', 'update', 'delete'] as const)
                .filter(operation => rules[operation] !== null)
                .map(operation => `books/${name} ${operation}`)
        )
        expect(Object.keys(WRITES).sort()).toEqual(permitted.sort())
    })

    test.each(
        Object.entries(WRITES)
    )('%s is refused after the same write takes the right away', async (key, { needs, write }) => {
        const { user, lose } = await withRight(needs)
        const used = await write()
        // A case for another collection or operation would leave its key with no test
        expect(`${used.collection} ${used.op === 'insert' ? 'create' : used.op}`).toBe(key)
        await expect(sendWrites(user, [lose, used])).rejects.toMatchObject(noAccess)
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

// A guest with no level writes by a membership alone: `server/access/shares.ts` says which writes. A new write of a
// bookkeeper fails here until that file names it
describe('the writes of a guest with no level', () => {
    // `main` has the settings of the cases and `second` their records, so the guest is a member of both
    async function guestWith(role: 'read_only' | 'bookkeeper') {
        const user = await clients.signIn('guest')
        await join(user, 'main', role)
        await join(user, 'second', role)
        return user
    }

    test.each(Object.entries(WRITES))('%s', async (_key, { needs, write }) => {
        const used = await write()
        const stranger = await clients.signIn('guest')
        await expect(sendWrites(stranger, [used])).rejects.toSatisfy(refused)
        const viewer = await guestWith('read_only')
        await expect(sendWrites(viewer, [used])).rejects.toSatisfy(refused)
        const editor = await guestWith('bookkeeper')
        const answer = sendWrites(editor, [used])
        if (needs === 'admin of the second book') await answer
        else await expect(answer).rejects.toSatisfy(refused)
    })

    // A stale row passes the rules, so the share of the guard decides: the membership of the book, with its role. The
    // lines have no guard, and the live check refuses them
    describe.each([
        { name: 'no membership', slugs: [], role: '', line: noAccess },
        {
            name: 'a membership that reads',
            slugs: ['main', 'second'],
            role: 'read_only',
            line: readOnlyBook,
        },
        {
            name: 'a membership of another book',
            slugs: ['third'],
            role: 'bookkeeper',
            line: noAccess,
        },
    ] as const)('with a stale row and $name', ({ slugs, role, line }) => {
        test.each(Object.entries(WRITES))('%s', async (key, { write }) => {
            const used = await write()
            const user = await clients.signIn('guest')
            for (const slug of slugs) await join(user, slug, role)
            for (const slug of ['main', 'second'] as const) {
                await staleAccess(server, owner, user.id, bookId(slug))
            }
            const reason = key.startsWith('books/journal_lines')
                ? line
                : { code: 'rejected', reason: 'package_no_access' }
            await expect(sendWrites(user, [used])).rejects.toMatchObject(reason)
        })
    })

    // The share is asked for the row before and after: a row goes neither into a book of the guest nor out of one
    const moves = Object.entries(WRITES).filter(
        ([key, { needs }]) => key.endsWith(' update') && needs === 'admin of the second book'
    )

    test.each(moves)('%s cannot move the row to or from another book', async (_key, { write }) => {
        const used = await write()
        if (used.op !== 'update') throw new Error('not an update')
        const moved = { ...used, set: { ...used.set, book: bookId('main') } }
        for (const slug of ['second', 'main'] as const) {
            const editor = await clients.signIn('guest')
            await join(editor, slug, 'bookkeeper')
            await expect(sendWrites(editor, [moved])).rejects.toSatisfy(refused)
        }
    })

    // The lines have no guard, so no share is asked for them
    test.each(
        moves.filter(([key]) => !key.startsWith('books/journal_lines'))
    )('%s cannot move the row with a stale row of the other book', async (_key, { write }) => {
        const used = await write()
        if (used.op !== 'update') throw new Error('not an update')
        const moved = { ...used, set: { ...used.set, book: bookId('main') } }
        for (const slug of ['second', 'main'] as const) {
            const editor = await clients.signIn('guest')
            await join(editor, slug, 'bookkeeper')
            const other = slug === 'second' ? 'main' : 'second'
            await staleAccess(server, owner, editor.id, bookId(other))
            await expect(sendWrites(editor, [moved])).rejects.toMatchObject({
                reason: 'package_no_access',
            })
        }
    })
})

// A lower default level reaches the people who are no members with the job, and not with the write (the same kind of
// late read as G135: one write cannot change the rows of each user in its limit). The job runs at once and the harness
// cannot hold it. So the test puts the old row back with full authority, which is the state before the job
test('before the job, a person who lost the default level reads the book and writes nothing', async () => {
    const person = await newMember()
    const { user, book, level, can_write, is_admin, is_books_admin, source } = (
        await accessOf(person)
    ).main as Row
    const booksAdmin = await newMember()
    await makeBooksAdmin(booksAdmin)
    // Made now: some of them need a new member, who gets the default level
    const attempts: [string, Write][] = []
    for (const [name, { write }] of Object.entries(WRITES)) attempts.push([name, await write()])
    await update(booksAdmin, BOOKS, bookId('main'), { default_level: 'none' })
    await settleJobs(server)
    await server.records.create(ACCESS, {
        id: newId(),
        user,
        book,
        level,
        can_write,
        is_admin,
        is_books_admin,
        source,
    })
    const readsMain = async () =>
        (await rows(person, SETTINGS)).some(row => row.book === bookId('main'))
    expect(await readsMain()).toBe(true)

    // By the default level the person was a bookkeeper of `main`. The writes that a rule gives to a bookkeeper (the
    // accounts and the journal) are of the second book here. So the old row passes no rule of these writes, and the rules
    // answer before the live check
    const byRule = (error: { code?: string }) =>
        ['rule_denied', 'not_found'].includes(error.code ?? '')
    for (const [name, attempt] of attempts) {
        await expect(sendWrites(person, [attempt]), name).rejects.toSatisfy(byRule)
    }

    await server.cron.run('books', 'books.access')
    await settleJobs(server)
    expect(await readsMain()).toBe(false)
    await update(booksAdmin, BOOKS, bookId('main'), { default_level: 'bookkeeper' })
    await settleJobs(server)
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

// A read gives at most 10,000 rows. A part of the job for 101 books has 19 users: 3 of the seed, the keeper and 15
// admins. The owners and the admins have a row in each book, so 17 users have more than 10,000 rows in 650 books
describe('a rebuild of more than 100 books', () => {
    const BOOK_COUNT = 650
    const ADMIN_COUNT = 15
    const CHANGED = 101
    let many: TestServer
    let manyClients: ReturnType<typeof testClients>
    let manyOwner: Client
    let keeper: SignedInClient
    const ids: string[] = []

    beforeAll(async () => {
        many = await startWithJobs(() => startCoreServer())
        manyClients = testClients(many)
        for (let n = 0; n < BOOK_COUNT; n++) {
            const book = { name: `Book ${n}`, slug: `book-${n}`, default_level: 'none' }
            ids.push((await many.records.create(BOOKS, book)).id)
        }
        // Before the admins: the users are in the order of their ids, which is the order of their start
        keeper = await manyClients.signIn('member')
        await many.records.create(MEMBERS, { book: ids[0], user: keeper.id, role: 'bookkeeper' })
        for (let n = 0; n < ADMIN_COUNT; n++) await many.signIn({ role: 'admin' })
        await settleJobs(many)
        manyOwner = await signedInOwner(many)
    })

    afterAll(async () => {
        manyClients?.close()
        manyOwner?.connection.close()
        await many?.stop()
    })

    test('reads each row of its users', async () => {
        await manyOwner.connection.write(
            ids.slice(0, CHANGED).map(id => ({
                op: 'update' as const,
                collection: BOOKS,
                id,
                set: { default_level: 'read_only' },
            }))
        )
        // A cut read makes the job create a row that is there, and the job fails
        await settleJobs(many)
        // Without the first book, which the server made at its start
        const levels = (await rows(keeper, ACCESS))
            .filter(row => ids.includes(String(row.book)))
            .map(row => row.level)
            .sort()
        expect(levels).toEqual(['bookkeeper', ...Array(CHANGED - 1).fill('read_only')])
    })
})

describe('a row says where its level comes from', () => {
    const sourcesOf = async (user: { id: string }) =>
        Object.fromEntries(
            Object.entries(await accessOf(user)).map(([slug, row]) => [slug, row.source])
        )

    test('the role in the organization', async () => {
        expect(await sourcesOf(owner)).toEqual({
            main: 'org_role',
            second: 'org_role',
            third: 'org_role',
        })
    })

    test('the default of the book, then the role in the book', async () => {
        const user = await newMember()
        expect(await sourcesOf(user)).toEqual({ main: 'default', third: 'default' })
        await join(user, 'main', 'bookkeeper')
        expect((await sourcesOf(user)).main).toBe('member')
    })

    test('an admin of the package, and the access of core that lowers it', async () => {
        const user = await newMember()
        await makeBooksAdmin(user)
        expect((await sourcesOf(user)).main).toBe('books_admin')
        await grant(user, 'readonly')
        expect((await sourcesOf(user)).main).toBe('package')
    })
})

describe('who reads the access rows of another person', () => {
    const othersIn = async (client: SignedInClient, slug: BookSlug) =>
        (await rows(client, ACCESS)).filter(
            row => row.user !== client.id && row.book === bookId(slug)
        ).length

    test('a reader reads none; an admin of a book reads that book only, also archived', async () => {
        const reader = await newMember()
        await join(reader, 'main', 'read_only')
        expect(await othersIn(reader, 'main')).toBe(0)

        const admin = await newMember()
        await join(admin, 'second', 'admin')
        expect(await othersIn(admin, 'second')).toBeGreaterThan(0)
        expect(await othersIn(admin, 'main')).toBe(0)

        await update(owner, BOOKS, bookId('second'), { archived: true })
        await settleJobs(server)
        expect(await othersIn(admin, 'second')).toBeGreaterThan(0)
        await update(owner, BOOKS, bookId('second'), { archived: false })
        await settleJobs(server)
    })

    test('an admin of the package reads each book', async () => {
        const user = await newMember()
        await makeBooksAdmin(user)
        await hasLevels(user, { main: 'admin', second: 'admin', third: 'admin' })
        for (const slug of ['main', 'second', 'third'] as const) {
            expect(await othersIn(user, slug)).toBeGreaterThan(0)
        }
    })
})
