import { connect, newId, type Row } from '@ferrobase/client'
import { slowRuleOf } from '@tinycld/core/server/reports/slow-rule'
import {
    type Client,
    denied,
    insert,
    remove,
    rows,
    startCoreServer,
    type TestServer,
    unseen,
    untilPasses,
    update,
} from '@tinycld/core/server-test-helpers'
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest'
import schema from '../schema'
import {
    BOOKS_OF_TEST,
    type BookSlug,
    emailOf,
    OWNER,
    type PersonName,
    TEST_ENV,
} from './test-books'
import { writeLedger } from './test-ledger'
import { writeMasters } from './test-masters'

const BOOKS = 'books/books'
const MEMBERS = 'books/book_members'
const ADMINS = 'books/admins'
const ACCESS = 'books/book_access'
const SETTINGS = 'books/settings'
const SEQUENCES = 'books/doc_sequences'
const OVERRIDES = 'books/close_overrides'

const LEDGER = [
    'books/accounts',
    'books/journal_entries',
    'books/journal_lines',
    'books/account_balances',
    'books/account_totals',
    'books/repair_runs',
]

const MASTERS = [
    'books/customers',
    'books/vendors',
    'books/party_contacts',
    'books/products',
    'books/bundle_items',
    'books/tax_agencies',
    'books/tax_rates',
    'books/tax_rate_components',
]

/** Each collection whose rows belong to a book. */
const OF_A_BOOK = [MEMBERS, ACCESS, SETTINGS, SEQUENCES, OVERRIDES, ...LEDGER, ...MASTERS]
const COLLECTIONS = [BOOKS, ADMINS, ...OF_A_BOOK]

const readOnly = { code: 'rejected', reason: 'package_read_only' }
const pastLimit = { code: 'rejected', reason: 'field_limit' }
const fixedField = { code: 'rejected', reason: 'field_fixed' }

let server: TestServer
const clients = new Map<string, Client>()
const books = new Map<BookSlug, string>()
/** The codes of the errors that a connection reports without a caller. */
const connectionErrors: string[] = []

/** An open connection of a user of the seed. */
async function signedIn(email: string): Promise<Client> {
    const known = clients.get(email)
    if (known !== undefined) return known
    const { id, token } = await server.signInAs(email)
    const url = `${server.url.replace(/^http/, 'ws')}/ws`
    const onProtocolError = ({ code }: { code: string }) => connectionErrors.push(code)
    const connection = connect({ url, auth: () => token, onProtocolError })
    const client = { id, connection }
    clients.set(email, client)
    await vi.waitFor(() => expect(connection.status()).toBe('open'), { timeout: 5_000 })
    return client
}

const person = (name: PersonName) => signedIn(emailOf(name))
const owner = () => signedIn(OWNER)
const bookId = (slug: BookSlug) => books.get(slug) ?? ''

const idOf = (row: Row | undefined) => String(row?.id)

async function rowOfBook(client: Client, address: string, slug: BookSlug) {
    const row = (await rows(client, address)).find(found => found.book === bookId(slug))
    if (row === undefined) throw new Error(`no row of ${slug} in ${address}`)
    return { ...row, id: idOf(row) }
}

const memberRow = (slug: BookSlug, user: string) => ({
    id: newId(),
    book: bookId(slug),
    user,
    role: 'read_only',
})
const overrideRow = (slug: BookSlug, user: string) => ({
    id: newId(),
    book: bookId(slug),
    user,
    reason: 'A late bill',
    expires_at: Date.now() + 3_600_000,
})

beforeAll(async () => {
    server = await startCoreServer(TEST_ENV)
    const found = await rows(await owner(), BOOKS)
    for (const { slug } of BOOKS_OF_TEST) {
        books.set(slug, found.find(row => row.slug === slug)?.id as string)
    }
    // A row of the second book in each collection that has no row from the seed
    await insert(await owner(), OVERRIDES, overrideRow('second', (await person('other')).id))
    await insert(await owner(), OVERRIDES, overrideRow('main', (await person('keeper')).id))
    await writeLedger(server, bookId('second'))
    await writeMasters(server, bookId('second'))
})

afterAll(async () => {
    for (const { connection } of clients.values()) connection.close()
    await server?.stop()
})

describe('reads', () => {
    test('each collection with a book is in the list of this file', () => {
        const withBook = Object.entries(schema.compiled.collections)
            .filter(([, collection]) => 'book' in collection.fields)
            .map(([name]) => `books/${name}`)
        expect(withBook.sort()).toEqual([...OF_A_BOOK].sort())
    })

    test('a member of one book reads nothing of the other book', async () => {
        const inSecond = async (client: Client, address: string) =>
            (await rows(client, address)).filter(
                row => row.book === bookId('second') && row.user !== client.id
            )
        for (const address of OF_A_BOOK) {
            expect(await inSecond(await owner(), address), address).not.toEqual([])
            for (const name of ['keeper', 'manager', 'reader'] as const) {
                expect(await inSecond(await person(name), address), `${name} ${address}`).toEqual(
                    []
                )
            }
        }
        const names = (await rows(await person('keeper'), BOOKS)).map(row => row.slug)
        expect(names).toEqual(['main'])
        expect((await rows(await person('manager'), BOOKS)).map(row => row.slug)).toEqual(['main'])
    })

    test('a person who is not an admin of a book sees the own access row only', async () => {
        const keeper = await person('keeper')
        expect((await rows(keeper, ACCESS)).map(row => row.user)).toEqual([keeper.id])
        const manager = await person('manager')
        const seen = await rows(manager, ACCESS)
        expect(seen.length).toBeGreaterThan(1)
        expect(new Set(seen.map(row => row.book))).toEqual(new Set([bookId('main')]))
    })

    // A person reads the own membership: it is the share of a guest
    test('members and overrides are for the admins of the book', async () => {
        for (const name of ['reader', 'keeper'] as const) {
            const client = await person(name)
            const others = (await rows(client, MEMBERS)).filter(row => row.user !== client.id)
            expect(others).toEqual([])
            expect(await rows(client, OVERRIDES)).toEqual([])
        }
        expect(await rows(await person('manager'), MEMBERS)).not.toEqual([])
        expect(await rows(await person('manager'), OVERRIDES)).not.toEqual([])
    })

    test('a user with no book reads nothing', async () => {
        const guest = await person('guest')
        for (const address of COLLECTIONS) {
            expect(await rows(guest, address), address).toEqual([])
        }
    })

    test('no read rule costs a subquery for each row', () => {
        for (const name of Object.keys(schema.compiled.collections)) {
            expect(slowRuleOf(schema, name), name).toBeNull()
        }
    })
})

describe('writes', () => {
    /** The writes that only an admin of the book or of the package can make. */
    async function refusesEachWrite(name: PersonName) {
        const client = await person(name)
        const admin = await owner()
        const settings = await rowOfBook(client, SETTINGS, 'main')
        const sequence = await rowOfBook(client, SEQUENCES, 'main')
        // Of another person: the caller reads the own membership, and no other
        const members = await rows(admin, MEMBERS)
        const member = {
            id: idOf(members.find(row => row.book === bookId('main') && row.user !== client.id)),
        }
        const override = await rowOfBook(admin, OVERRIDES, 'main')
        const grant = idOf((await rows(client, ADMINS))[0])

        await expect(update(client, SETTINGS, settings.id, { phone: '1' })).rejects.toMatchObject(
            denied
        )
        await expect(
            update(client, SEQUENCES, sequence.id, { next_number: 9 })
        ).rejects.toMatchObject(denied)
        await expect(update(client, BOOKS, bookId('main'), { name: 'Mine' })).rejects.toMatchObject(
            denied
        )
        await expect(insert(client, MEMBERS, memberRow('main', client.id))).rejects.toMatchObject(
            denied
        )
        await expect(
            insert(client, OVERRIDES, overrideRow('main', client.id))
        ).rejects.toMatchObject(denied)
        await expect(
            insert(client, ADMINS, { id: newId(), user: client.id })
        ).rejects.toMatchObject(denied)
        await expect(remove(client, ADMINS, grant)).rejects.toMatchObject(denied)
        // The user cannot read these rows
        await expect(update(client, MEMBERS, member.id, { role: 'admin' })).rejects.toMatchObject(
            unseen
        )
        await expect(remove(client, MEMBERS, member.id)).rejects.toMatchObject(unseen)
        await expect(
            update(client, OVERRIDES, override.id, { expires_at: 1 })
        ).rejects.toMatchObject(unseen)
    }

    test('a reader writes nothing', async () => {
        await refusesEachWrite('reader')
    })

    test('a bookkeeper changes no setting, no sequence and no member', async () => {
        await refusesEachWrite('keeper')
    })

    test('read-only package access refuses each write', async () => {
        const limited = await person('limited')
        const admin = await owner()
        const row = { id: newId(), user: limited.id, pkg: 'books', access: 'readonly' }
        await insert(admin, 'core/org_pkg_access', row)
        const settings = await rowOfBook(admin, SETTINGS, 'main')
        const sequence = await rowOfBook(admin, SEQUENCES, 'main')
        const member = await rowOfBook(admin, MEMBERS, 'main')
        const override = await rowOfBook(admin, OVERRIDES, 'main')
        const grant = idOf((await rows(admin, ADMINS))[0])

        const writes = [
            () => update(limited, BOOKS, bookId('main'), { name: 'Mine' }),
            () => update(limited, SETTINGS, settings.id, { phone: '1' }),
            () => update(limited, SEQUENCES, sequence.id, { next_number: 9 }),
            () => insert(limited, MEMBERS, memberRow('main', limited.id)),
            () => update(limited, MEMBERS, member.id, { role: 'admin' }),
            () => remove(limited, MEMBERS, member.id),
            () => insert(limited, ADMINS, { id: newId(), user: limited.id }),
            () => remove(limited, ADMINS, grant),
            () => insert(limited, OVERRIDES, overrideRow('main', limited.id)),
            () => update(limited, OVERRIDES, override.id, { expires_at: 1 }),
        ]
        for (const write of writes) {
            await expect(write()).rejects.toMatchObject(readOnly)
        }
    })

    test('nobody writes book_access, also not an owner', async () => {
        const admin = await owner()
        const mine = (await rows(admin, ACCESS)).find(row => row.user === admin.id)
        const keeper = await person('keeper')
        const forged = {
            id: newId(),
            user: keeper.id,
            book: bookId('second'),
            level: 'admin',
            can_write: true,
            is_admin: true,
            is_books_admin: true,
        }
        await expect(insert(admin, ACCESS, forged)).rejects.toMatchObject(denied)
        await expect(insert(keeper, ACCESS, forged)).rejects.toMatchObject(denied)
        await expect(
            update(admin, ACCESS, idOf(mine), { level: 'read_only' })
        ).rejects.toMatchObject(denied)
        await expect(remove(admin, ACCESS, idOf(mine))).rejects.toMatchObject(denied)
    })

    test('no client creates or deletes a book, its settings or a sequence', async () => {
        const admin = await owner()
        const book = { id: newId(), name: 'New', slug: 'new-book', default_level: 'none' }
        await expect(insert(admin, BOOKS, book)).rejects.toMatchObject(denied)
        await expect(remove(admin, BOOKS, bookId('third'))).rejects.toMatchObject(denied)
        const settings = await rowOfBook(admin, SETTINGS, 'third')
        await expect(remove(admin, SETTINGS, settings.id)).rejects.toMatchObject(denied)
        await expect(
            insert(admin, SETTINGS, { id: newId(), book: bookId('third') })
        ).rejects.toMatchObject(denied)
        const sequence = await rowOfBook(admin, SEQUENCES, 'third')
        await expect(remove(admin, SEQUENCES, sequence.id)).rejects.toMatchObject(denied)
        const override = await rowOfBook(admin, OVERRIDES, 'main')
        await expect(remove(admin, OVERRIDES, override.id)).rejects.toMatchObject(denied)
    })

    test('no client writes a field of the server', async () => {
        const admin = await owner()
        const settings = await rowOfBook(admin, SETTINGS, 'main')
        const sequence = await rowOfBook(admin, SEQUENCES, 'main')
        const writes = [
            () => update(admin, BOOKS, bookId('main'), { slug: 'mine' }),
            () => update(admin, BOOKS, bookId('main'), { create_request: 'mine' }),
            () => update(admin, SETTINGS, settings.id, { currency: 'EUR' }),
            () => update(admin, SETTINGS, settings.id, { costing_locked: true }),
            () => update(admin, SETTINGS, settings.id, { book: bookId('second') }),
            () => update(admin, SEQUENCES, sequence.id, { doc_type: 'bill' }),
            () => update(admin, SEQUENCES, sequence.id, { book: bookId('second') }),
            () =>
                insert(admin, OVERRIDES, {
                    ...overrideRow('main', admin.id),
                    granted_by: bookId('main'),
                }),
        ]
        for (const write of writes) {
            await expect(write()).rejects.toMatchObject(denied)
        }
    })

    test('a row cannot move to a book where the user cannot write', async () => {
        const manager = await person('manager')
        const member = await insert(manager, MEMBERS, memberRow('main', (await person('guest')).id))
        const override = await rowOfBook(manager, OVERRIDES, 'main')
        const second = bookId('second')
        await expect(update(manager, MEMBERS, member.id, { book: second })).rejects.toMatchObject(
            denied
        )
        await expect(
            update(manager, OVERRIDES, override.id, { book: second })
        ).rejects.toMatchObject(denied)
        await remove(manager, MEMBERS, member.id)
    })

    test('a row stays with its book and its person, also for an admin of both books', async () => {
        const admin = await owner()
        const member = await rowOfBook(admin, MEMBERS, 'main')
        const override = await rowOfBook(admin, OVERRIDES, 'main')
        const writes = [
            () => update(admin, MEMBERS, member.id, { book: bookId('third') }),
            () => update(admin, MEMBERS, member.id, { user: admin.id }),
            () => update(admin, OVERRIDES, override.id, { book: bookId('third') }),
            () => update(admin, OVERRIDES, override.id, { user: admin.id }),
            () => update(admin, OVERRIDES, override.id, { reason: 'Another reason' }),
        ]
        for (const write of writes) {
            await expect(write()).rejects.toMatchObject(fixedField)
        }
    })

    test('the server names the person who gave an override', async () => {
        const manager = await person('manager')
        const row = overrideRow('main', (await person('keeper')).id)
        await insert(manager, OVERRIDES, row)
        const stored = (await rows(manager, OVERRIDES)).find(found => found.id === row.id)
        expect(stored?.granted_by).toBe(manager.id)
    })

    test('an admin of a book changes its settings, its sequences and its members', async () => {
        const manager = await person('manager')
        const settings = await rowOfBook(manager, SETTINGS, 'main')
        const sequence = await rowOfBook(manager, SEQUENCES, 'main')
        await update(manager, SETTINGS, settings.id, { phone: '555' })
        await update(manager, SEQUENCES, sequence.id, { prefix: 'A-', next_number: 5 })
        const row = await insert(manager, MEMBERS, memberRow('main', (await person('guest')).id))
        await update(manager, MEMBERS, row.id, { role: 'bookkeeper' })
        await remove(manager, MEMBERS, row.id)
        // Not the book itself: that is for an admin of the package
        await expect(
            update(manager, BOOKS, bookId('main'), { name: 'Mine' })
        ).rejects.toMatchObject(denied)
    })

    test('an admin of the package archives a book and takes it back', async () => {
        const books_ = await person('books')
        await update(books_, BOOKS, bookId('third'), { archived: true })
        await update(books_, BOOKS, bookId('third'), { archived: false })
        const grant = { id: newId(), user: (await person('reader')).id }
        await insert(books_, ADMINS, grant)
        await remove(books_, ADMINS, grant.id)
    })

    test('a value past its limit is refused', async () => {
        const admin = await owner()
        const settings = await rowOfBook(admin, SETTINGS, 'main')
        const sequence = await rowOfBook(admin, SEQUENCES, 'main')
        await expect(
            update(admin, SETTINGS, settings.id, { fiscal_year_start_month: 13 })
        ).rejects.toMatchObject({ ...pastLimit, field: 'fiscal_year_start_month' })
        await expect(
            update(admin, SEQUENCES, sequence.id, { next_number: 0 })
        ).rejects.toMatchObject(pastLimit)
        await expect(
            update(admin, BOOKS, bookId('main'), { name: 'x'.repeat(121) })
        ).rejects.toMatchObject(pastLimit)
    })
})

test('the audit log has the change of a setting and not the tax number', async () => {
    const admin = await owner()
    const settings = await rowOfBook(admin, SETTINGS, 'main')
    await update(admin, SETTINGS, settings.id, { business_name: 'Acme', tax_id: '12-3456789' })
    const entries = (await rows(admin, 'core/audit_logs')).filter(
        row => row.resource_type === SETTINGS && row.resource_id === settings.id
    )
    const text = JSON.stringify(entries)
    expect(text).toContain('Acme')
    expect(text).toContain('[redacted]')
    expect(text).not.toContain('12-3456789')
})

test('a disabled user loses the connection and reads nothing', async () => {
    const leaver = await person('leaver')
    expect(await rows(leaver, SETTINGS)).not.toEqual([])
    const admin = await server.signInAs(OWNER)
    const answer = await admin.fetch(`/api/auth/admin/users/${leaver.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ disabled: true }),
    })
    expect(answer.status).toBe(200)
    await untilPasses(() => expect(leaver.connection.status()).not.toBe('open'))
    await untilPasses(() => expect(connectionErrors).toEqual(['session_ended']))
    await expect(server.signInAs(emailOf('leaver'))).rejects.toThrow()
})
