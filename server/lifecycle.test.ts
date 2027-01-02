import { readFileSync } from 'node:fs'
import { connect, newId, type Row } from '@ferrobase/client'
import {
    type Client,
    insert,
    remove,
    rows,
    startCoreServer,
    type TestServer,
    testClients,
    untilPasses,
    update,
} from '@tinycld/core/server-test-helpers'
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest'
import schema from '../schema'
import { RECORDS_OF_A_BOOK, ROWS_OF_A_BOOK } from './access/of-a-book'
import { emailOf, OWNER, type PersonName, TEST_ENV } from './test-books'
import { accountRow, balanceRow, entryRow, lineRow, repairRow, totalRow } from './test-ledger'
import {
    agencyRow,
    bundleItemRow,
    contactRow,
    customerRow,
    liabilityAccount,
    ownRateRow,
    productRow,
    serviceRow,
    vendorRow,
    writeGroup,
} from './test-masters'

const BOOKS = 'books/books'
const MEMBERS = 'books/book_members'
const ADMINS = 'books/admins'
const ACCESS = 'books/book_access'
const SETTINGS = 'books/settings'
const LEVELS = 'core/org_pkg_access'
const SEQUENCES = 'books/doc_sequences'
const OVERRIDES = 'books/close_overrides'

/** The prefix and the first number of each sequence of a new book. */
const FRESH: Record<string, [string, number]> = {
    journal: ['', 1],
    transfer: ['TR-', 1],
    invoice: ['', 1001],
    sales_receipt: ['', 1001],
    estimate: ['', 1001],
    bill: ['', 1001],
    expense: ['', 1001],
    payment: ['', 1001],
    bill_payment: ['', 1001],
    credit_memo: ['', 1001],
    vendor_credit: ['', 1001],
    vendor_refund: ['', 1001],
    refund_receipt: ['', 1001],
    write_off: ['', 1001],
    deposit: ['', 1001],
    inventory_adjustment: ['IA-', 1],
    statement: ['ST-', 1001],
    purchase_order: ['', 1001],
}

const rejected = (reason: string, message?: string, field?: string) => ({
    code: 'rejected',
    reason,
    ...(message && { message }),
    ...(field && { field }),
})
const noAccess = rejected('book_no_access')
const lastBook = rejected('book_last', 'The last book cannot be deleted.')

interface CopyArgs {
    copyFrom?: string
    copyKinds?: string[]
}

const newBook = (set: Record<string, unknown> & CopyArgs = {}) => {
    const id = newId()
    const slug = `b-${id.slice(-12).toLowerCase()}`
    const args: { id: string; name: string; slug: string; defaultLevel: string } & CopyArgs = {
        id,
        name: 'Second',
        slug,
        defaultLevel: 'none',
        ...set,
    }
    return args
}

const create = (client: Client, args: ReturnType<typeof newBook>) =>
    client.connection.call('books.createBook', args)
const deleteBook = (client: Client, id: string) =>
    client.connection.call('books.deleteBook', { id })

const ofBook = async (client: Client, address: string, book: string) =>
    (await rows(client, address)).filter(row => row.book === book)

const bookRow = async (client: Client, id: string) =>
    (await rows(client, BOOKS)).find(row => row.id === id)

async function sequencesOf(client: Client, book: string) {
    const found = await ofBook(client, SEQUENCES, book)
    return Object.fromEntries(found.map(row => [row.doc_type, [row.prefix ?? '', row.next_number]]))
}

const ONE_PIXEL_PNG = Uint8Array.from(
    atob(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhWpk5QAAAABJRU5ErkJggg=='
    ),
    char => char.charCodeAt(0)
)

/** The rows of the schema that are of one book: the field that names the book, of each such collection. */
const FIELDS_OF_A_BOOK = Object.entries(schema.compiled.collections).flatMap(([name, { fields }]) =>
    Object.entries(fields)
        .filter(([, field]) => field.type === 'relation' && field.target === 'books')
        .map(([field]) => ({ name, field }))
)

/** The fields of a book that are in neither list of `server/access/of-a-book.ts`. */
function inNoList(fields: readonly { name: string; field: string }[]) {
    const goes = Object.keys(ROWS_OF_A_BOOK)
    return fields
        .filter(({ name, field }) => {
            if (!goes.includes(name)) return !Object.hasOwn(RECORDS_OF_A_BOOK, name)
            const found = schema.compiled.collections[name]?.fields[field]
            return found?.type !== 'relation' || found.onDelete !== 'cascade'
        })
        .map(({ name, field }) => `${name}.${field}`)
}

// A new collection with a relation to a book must be in one of the two lists
test('each collection of a book goes with it or blocks its delete', () => {
    expect(inNoList(FIELDS_OF_A_BOOK)).toEqual([])
    // A name that each object has is in no list
    expect(inNoList([{ name: 'constructor', field: 'book' }])).toEqual(['constructor.book'])
})

/** The rows of a collection as this user has them now, kept up to date by a subscription. */
function liveRows({ connection }: Client, address: string) {
    const found = new Map<string, Row>()
    return new Promise<Map<string, Row>>((resolve, reject) => {
        const set = (row: Row) => found.set(String(row.id), row)
        connection.subscribe(
            address,
            { where: null },
            {
                onSnapshot(all) {
                    found.clear()
                    all.forEach(set)
                    resolve(found)
                },
                onDelta(changed, deletes) {
                    changed.forEach(set)
                    for (const id of deletes) found.delete(id)
                },
                onInsert: set,
                onUpdate: set,
                onDelete: id => found.delete(id),
                onError: reject,
            }
        )
    })
}

const inParts = <T>(values: readonly T[], size: number) =>
    Array.from({ length: Math.ceil(values.length / size) }, (_, part) =>
        values.slice(part * size, (part + 1) * size)
    )

describe('a book with many rows', () => {
    const MANY_MEMBERS = 300
    const MANY_OVERRIDES = 1_000
    const MANY_BOOKS = 66
    let server: TestServer
    let clients: ReturnType<typeof testClients>
    let owner: Client
    /** An admin of the large book, who has it open. */
    let watcher: Client
    let book: string

    async function insertAll(address: string, records: Row[], size: number) {
        for (const part of inParts(records, size)) {
            await owner.connection.write(
                part.map(row => ({ op: 'insert' as const, collection: address, row })),
                { jsonFields: new Set(Object.keys(part[0] ?? {})) }
            )
        }
    }

    beforeAll(async () => {
        server = await startCoreServer(TEST_ENV)
        clients = testClients(server)
        const signedIn = async (email: string) => {
            const { id, token } = await server.signInAs(email)
            const url = `${server.url.replace(/^http/, 'ws')}/ws`
            const connection = connect({ url, auth: () => token })
            await vi.waitFor(() => expect(connection.status()).toBe('open'), { timeout: 5_000 })
            return { id, connection }
        }
        owner = await signedIn(OWNER)
        watcher = await signedIn(emailOf('keeper'))
        const users = [watcher.id]
        while (users.length < MANY_MEMBERS) {
            users.push((await server.signIn({ role: 'member' })).id)
        }
        const there = (await rows(owner, BOOKS)).length
        const made = newBook()
        book = made.id
        await create(owner, made)
        for (let count = there + 1; count < MANY_BOOKS; count += 1) await create(owner, newBook())
        await insertAll(
            MEMBERS,
            users.map(user => ({
                id: newId(),
                book,
                user,
                role: user === watcher.id ? 'admin' : 'read_only',
            })),
            25
        )
        await insertAll(
            OVERRIDES,
            Array.from({ length: MANY_OVERRIDES }, () => ({
                id: newId(),
                book,
                user: watcher.id,
                reason: 'A late bill',
                expires_at: Date.now() + 3_600_000,
            })),
            100
        )
        // A chart of three levels, and the rows that the ledger derives: no entry, so the book is empty
        const { records } = server
        const top = await records.create('books/accounts', accountRow(book))
        const sub = { name: 'Petty', name_key: `${top.id}:petty`, parent: top.id }
        const middle = await records.create('books/accounts', accountRow(book, sub))
        const low = { name: 'Till', name_key: `${middle.id}:till`, parent: middle.id }
        await records.create('books/accounts', accountRow(book, low))
        await records.create('books/account_balances', balanceRow(book, top.id))
        await records.create('books/account_totals', totalRow(book, top.id))
        await records.create('books/repair_runs', repairRow(book))
        // The rows that the test counts come with the writes above. A job that goes on adds no row of this book
        await server.jobs.idle()
    })

    afterAll(async () => {
        owner?.connection.close()
        watcher?.connection.close()
        clients?.close()
        await server?.stop()
    })

    test('is deleted, leaves no row and gives one entry with the counts', async () => {
        expect(await rows(owner, BOOKS)).toHaveLength(MANY_BOOKS)
        const goes = FIELDS_OF_A_BOOK.filter(({ name }) => Object.hasOwn(ROWS_OF_A_BOOK, name))
        const open = await Promise.all(
            [{ name: 'books', field: 'id' }, ...goes].map(async ({ name, field }) => ({
                name,
                field,
                rows: await liveRows(watcher, `books/${name}`),
            }))
        )
        const ofIt = ({ field, rows: live }: (typeof open)[number]) =>
            [...live.values()].filter(row => row[field] === book).map(row => String(row.id))
        const before = open.map(live => ({ name: live.name, ids: ofIt(live) }))
        // Each collection has a row of the book, so that its delete is proved
        for (const { name, ids } of before) expect(ids.length, name).toBeGreaterThan(0)
        const countOf = (name: string) => before.find(found => found.name === name)?.ids.length
        expect(countOf('book_members')).toBe(MANY_MEMBERS)
        expect(countOf('close_overrides')).toBe(MANY_OVERRIDES)

        await deleteBook(owner, book)

        await untilPasses(async () => {
            for (const live of open) expect(ofIt(live), live.name).toEqual([])
        })
        // A read with full authority: no rule hides a row that stayed
        for (const { name, ids } of before) {
            for (const part of inParts(ids, 50)) {
                const left = await Promise.all(
                    part.map(id => server.records.get(`books/${name}`, id))
                )
                expect(
                    left.filter(row => row !== null),
                    name
                ).toEqual([])
            }
        }
        const entries = (await rows(owner, 'core/audit_logs')).filter(
            entry => entry.resource_id === book && entry.verb !== 'created'
        )
        expect(entries.map(entry => entry.verb).sort()).toEqual(['books.rows_removed', 'deleted'])
        expect(entries.find(entry => entry.verb === 'books.rows_removed')).toMatchObject({
            actor: owner.id,
            resource_type: BOOKS,
            metadata: { book, members: MANY_MEMBERS, overrides: MANY_OVERRIDES, accounts: 3 },
        })
    })
})

describe('a new installation', () => {
    let server: TestServer
    let clients: ReturnType<typeof testClients>
    let owner: Client
    let member: Client

    beforeAll(async () => {
        server = await startCoreServer('firstrun')
        clients = testClients(server)
        owner = await clients.signIn('owner')
        member = await clients.signIn('member')
    })

    afterAll(async () => {
        clients?.close()
        await server?.stop()
    })

    const firstBook = async () => {
        const found = await rows(owner, BOOKS)
        expect(found).toHaveLength(1)
        return found[0] as Row
    }

    test('has a first book, with its settings and each sequence', async () => {
        await untilPasses(async () => {
            const book = await firstBook()
            expect(book).toMatchObject({ name: 'Books', slug: 'main' })
            expect(book.default_level).toBe('bookkeeper')
            expect(book.sort).toBe(0)
            expect(await ofBook(owner, SETTINGS, String(book.id))).toHaveLength(1)
            expect(await sequencesOf(owner, String(book.id))).toEqual(FRESH)
        })
    })

    test('the owner is admin of the first book, and a member is its bookkeeper', async () => {
        const level = async (client: Client) =>
            (await rows(client, ACCESS)).find(row => row.user === client.id)?.level
        await untilPasses(async () => {
            expect(await level(owner)).toBe('admin')
            expect(await level(member)).toBe('bookkeeper')
        })
    })

    test('the last book is not deleted', async () => {
        const book = await firstBook()
        await expect(deleteBook(owner, String(book.id))).rejects.toMatchObject(lastBook)
        await firstBook()
    })

    test('two deletes at one time leave one book', async () => {
        const first = await firstBook()
        const second = newBook()
        await create(owner, second)
        const done = await Promise.allSettled([
            deleteBook(owner, String(first.id)),
            deleteBook(owner, second.id),
        ])
        expect(done.map(result => result.status).sort()).toEqual(['fulfilled', 'rejected'])
        expect(done.find(result => result.status === 'rejected')).toMatchObject({
            reason: lastBook,
        })
        await firstBook()
    })
})

describe('the life of a book', () => {
    let server: TestServer
    let clients: ReturnType<typeof testClients>
    const people = new Map<string, Client>()

    async function signedIn(email: string): Promise<Client> {
        const known = people.get(email)
        if (known !== undefined) return known
        const { id, token } = await server.signInAs(email)
        const url = `${server.url.replace(/^http/, 'ws')}/ws`
        const connection = connect({ url, auth: () => token })
        const client = { id, connection }
        people.set(email, client)
        await vi.waitFor(() => expect(connection.status()).toBe('open'), { timeout: 5_000 })
        return client
    }
    const owner = () => signedIn(OWNER)
    const person = (name: PersonName) => signedIn(emailOf(name))

    const seedBook = async (slug: string) =>
        (await rows(await owner(), BOOKS)).find(row => row.slug === slug) as Row

    async function made(set: Record<string, unknown> & CopyArgs = {}) {
        const args = newBook(set)
        expect(await create(await owner(), args)).toEqual({ id: args.id })
        return args
    }

    beforeAll(async () => {
        server = await startCoreServer(TEST_ENV)
        clients = testClients(server)
    })

    afterAll(async () => {
        for (const { connection } of people.values()) connection.close()
        clients?.close()
        await server?.stop()
    })

    test('an admin of the books makes a book with its settings and each sequence', async () => {
        const admin = await person('books')
        const args = newBook({ name: 'Third party', defaultLevel: 'read_only' })
        expect(await create(admin, args)).toEqual({ id: args.id })
        expect(await bookRow(admin, args.id)).toMatchObject({
            name: 'Third party',
            slug: args.slug,
            default_level: 'read_only',
            created_by: admin.id,
        })
        expect(await ofBook(admin, SETTINGS, args.id)).toEqual([
            expect.objectContaining({
                currency: 'USD',
                fiscal_year_start_month: 1,
                threshold_1099: 200_000,
                purchase_lines: 'both',
                costing_method: 'fifo',
                costing_locked: false,
                setup_completed: false,
            }),
        ])
        expect(await sequencesOf(admin, args.id)).toEqual(FRESH)
        // In the same write: the creator reads the new book at once
        expect((await ofBook(admin, ACCESS, args.id)).map(row => row.user)).toContain(admin.id)
    })

    test('a second call with the same id gives the same book', async () => {
        const args = await made()
        expect(await create(await owner(), args)).toEqual({ id: args.id })
        const same = (await rows(await owner(), BOOKS)).filter(row => row.slug === args.slug)
        expect(same).toHaveLength(1)
        expect(await ofBook(await owner(), SEQUENCES, args.id)).toHaveLength(18)
    })

    test('the id of a book of another user or of another name makes no answer', async () => {
        const args = await made()
        const taken = rejected('book_id_taken', 'A book with this id is already there.')
        await expect(create(await person('books'), args)).rejects.toMatchObject(taken)
        await expect(create(await owner(), { ...args, name: 'Another' })).rejects.toMatchObject(
            taken
        )
        await expect(create(await owner(), { ...args, slug: 'another' })).rejects.toMatchObject(
            taken
        )
    })

    test.each([
        'settings',
        'new',
        'Has Space',
        '-a',
        'a'.repeat(33),
    ])('the slug "%s" is refused on its field', async slug => {
        const args = newBook({ slug })
        await expect(create(await owner(), args)).rejects.toMatchObject(
            rejected('book_slug', 'Choose another slug.', 'slug')
        )
        expect(await bookRow(await owner(), args.id)).toBeUndefined()
    })

    test('the slug of another book is refused on its field', async () => {
        const args = newBook({ slug: 'second' })
        await expect(create(await owner(), args)).rejects.toMatchObject({
            code: 'conflict',
            field: 'slug',
        })
        expect(await bookRow(await owner(), args.id)).toBeUndefined()
    })

    test('a name past its limit makes no book and no row of one', async () => {
        const args = newBook({ name: 'x'.repeat(121) })
        await expect(create(await owner(), args)).rejects.toMatchObject(
            rejected('field_limit', 'Use at most 120 characters.', 'name')
        )
        expect(await ofBook(await owner(), SETTINGS, args.id)).toEqual([])
    })

    test('a slug does not change', async () => {
        const args = await made()
        await expect(server.records.update(BOOKS, args.id, { slug: 'renamed' })).rejects.toThrow(
            "A book's slug cannot change."
        )
        await server.records.update(BOOKS, args.id, { name: 'Renamed' })
        expect(await bookRow(await owner(), args.id)).toMatchObject({ slug: args.slug })
    })

    test('a copy takes the currency and the first month of its source', async () => {
        const source = await made()
        const [settings] = await ofBook(await owner(), SETTINGS, source.id)
        await server.records.update(SETTINGS, String(settings?.id), {
            currency: 'CAD',
            fiscal_year_start_month: 4,
            business_name: 'Source Co',
        })
        const copy = await made({ copyFrom: source.id, copyKinds: ['accounts'] })
        const [copied] = await ofBook(await owner(), SETTINGS, copy.id)
        expect(copied).toMatchObject({ currency: 'CAD', fiscal_year_start_month: 4 })
        expect(copied?.business_name ?? '').toBe('')
    })

    test('a copy of a book that is not there makes nothing', async () => {
        const args = newBook({ copyFrom: newId() })
        await expect(create(await owner(), args)).rejects.toMatchObject(
            rejected('book_copy_source', 'The book to copy from does not exist.', 'copyFrom')
        )
        expect(await bookRow(await owner(), args.id)).toBeUndefined()
    })

    test('a delete takes the settings, the sequences, the members and the overrides', async () => {
        const args = await made()
        const admin = await owner()
        const keeper = await person('keeper')
        await insert(admin, MEMBERS, {
            id: newId(),
            book: args.id,
            user: keeper.id,
            role: 'read_only',
        })
        await insert(admin, OVERRIDES, {
            id: newId(),
            book: args.id,
            user: keeper.id,
            reason: 'A late bill',
            expires_at: Date.now() + 3_600_000,
        })
        await deleteBook(await person('books'), args.id)
        expect(await bookRow(admin, args.id)).toBeUndefined()
        for (const address of [ACCESS, MEMBERS, SETTINGS, SEQUENCES, OVERRIDES]) {
            expect(await ofBook(admin, address, args.id), address).toEqual([])
        }
    })

    test('a second delete, after a lost answer, ends as the first one', async () => {
        const args = await made()
        const admin = await person('books')
        await deleteBook(admin, args.id)
        await deleteBook(admin, args.id)
        await expect(deleteBook(await person('keeper'), args.id)).rejects.toMatchObject(noAccess)
    })

    test('a delete frees the logo of the book', async () => {
        const args = await made()
        const uploader = await server.signInAs(OWNER)
        const upload = await uploader.fetch('/api/files', {
            method: 'POST',
            headers: { 'content-type': 'image/png', 'x-file-name': 'logo.png' },
            body: ONE_PIXEL_PNG,
        })
        const { id: logo } = await upload.json()
        const [settings] = await ofBook(await owner(), SETTINGS, args.id)
        await server.records.update(SETTINGS, String(settings?.id), { logo })
        expect((await uploader.fetch(`/api/files/${logo}`)).status).toBe(200)
        await deleteBook(await owner(), args.id)
        expect((await uploader.fetch(`/api/files/${logo}`)).status).toBe(404)
    })

    test.each(['', '   '])('the name "%s" is refused on its field', async name => {
        const args = newBook({ name })
        const noName = rejected('book_name', 'Name the book.', 'name')
        await expect(create(await owner(), args)).rejects.toMatchObject(noName)
        expect(await bookRow(await owner(), args.id)).toBeUndefined()
        const there = await made()
        await expect(update(await owner(), BOOKS, there.id, { name })).rejects.toMatchObject(noName)
    })

    test('a second call with another level or another source is another call', async () => {
        const taken = rejected('book_id_taken', 'A book with this id is already there.')
        const source = await made()
        const plain = await made()
        await expect(
            create(await owner(), { ...plain, defaultLevel: 'read_only' })
        ).rejects.toMatchObject(taken)
        await expect(
            create(await owner(), { ...plain, copyFrom: source.id })
        ).rejects.toMatchObject(taken)
        const copy = await made({ copyFrom: source.id, copyKinds: ['accounts'] })
        const { copyFrom: _, ...noSource } = copy
        await expect(create(await owner(), noSource)).rejects.toMatchObject(taken)
        await expect(create(await owner(), { ...copy, copyFrom: plain.id })).rejects.toMatchObject(
            taken
        )
        await expect(
            create(await owner(), { ...copy, copyKinds: ['products'] })
        ).rejects.toMatchObject(taken)
        // The first call again, also after a change of the book
        await update(await owner(), BOOKS, copy.id, { default_level: 'read_only', name: 'New' })
        expect(await create(await owner(), copy)).toEqual({ id: copy.id })
    })

    test.each([
        'a draft with no line',
        'a draft with a line',
        'a posted entry',
    ])('%s blocks the delete of its book', async kind => {
        const args = await made()
        const { records } = server
        const account = await records.create('books/accounts', accountRow(args.id))
        const entry = await records.create('books/journal_entries', entryRow(args.id))
        if (kind !== 'a draft with no line') {
            const line = lineRow(args.id, entry.id, account.id)
            await records.create('books/journal_lines', line)
        }
        // A posted entry takes no new line, so the status comes after its line
        if (kind === 'a posted entry') {
            await records.update('books/journal_entries', entry.id, { status: 'posted' })
        }
        await expect(deleteBook(await owner(), args.id)).rejects.toMatchObject(
            rejected('book_not_empty', 'Only an empty book can be deleted.')
        )
        expect(await bookRow(await owner(), args.id)).toBeDefined()
        expect(await records.get('books/accounts', account.id)).not.toBeNull()
    })

    /** Writes one row of the masters in the book, and gives its id. */
    const ONE_ROW: Record<string, (book: string) => Promise<string>> = {
        customers: async book => (await add('books/customers', customerRow(book))).id,
        vendors: async book => (await add('books/vendors', vendorRow(book))).id,
        products: async book =>
            (await add('books/products', await serviceRow(server.records, book))).id,
        tax_agencies: async book => {
            const account = await liabilityAccount(server.records, book)
            return (await add('books/tax_agencies', agencyRow(book, account))).id
        },
    }
    const add = (collection: string, row: Row) => server.records.create(collection, row)

    // A contact and an item of a bundle are of the book of their record, which holds the book
    test('a book with a contact or a bundle item is not deleted', async () => {
        const args = await made()
        const customer = await add('books/customers', customerRow(args.id))
        await add('books/party_contacts', contactRow(args.id, { customer: customer.id }))
        const bundle = await add('books/products', productRow(args.id, { type: 'bundle' }))
        const item = await add('books/products', await serviceRow(server.records, args.id))
        await add('books/bundle_items', bundleItemRow(args.id, bundle.id, item.id))
        await expect(deleteBook(await owner(), args.id)).rejects.toMatchObject(
            rejected('book_not_empty', 'Only an empty book can be deleted.')
        )
    })

    // A rate is of an agency of its book, and a group has rates of it: no row of the two can be there alone
    test('a book with a group of rates is not deleted', async () => {
        const args = await made()
        const rate = async () =>
            (await add('books/tax_rates', await ownRateRow(server.records, args.id))).id
        await writeGroup(server, args.id, [await rate(), await rate()])
        await expect(deleteBook(await owner(), args.id)).rejects.toMatchObject(
            rejected('book_not_empty', 'Only an empty book can be deleted.')
        )
    })

    test.each(Object.keys(ONE_ROW))('a book with one of %s is not deleted', async name => {
        const args = await made()
        const write = ONE_ROW[name] as (book: string) => Promise<string>
        const id = await write(args.id)
        await expect(deleteBook(await owner(), args.id)).rejects.toMatchObject(
            rejected('book_not_empty', 'Only an empty book can be deleted.')
        )
        expect(await server.records.get(`books/${name}`, id)).not.toBeNull()
        // The control: without the row, the book is empty
        await server.records.delete(`books/${name}`, id)
        await deleteBook(await owner(), args.id)
        expect(await bookRow(await owner(), args.id)).toBeUndefined()
    })

    const sortOf = async (id: string) => (await bookRow(await owner(), id))?.sort

    test('a new book comes last in the list', async () => {
        const sorts = (await rows(await owner(), BOOKS)).map(row => Number(row.sort ?? 0))
        const highest = Math.max(...sorts)
        const first = await made()
        expect(await sortOf(first.id)).toBe(highest + 1)
        const second = await made()
        expect(await sortOf(second.id)).toBe(highest + 2)
    })

    // The request names the source of a copy, which a reader of the log need not know
    test('the log has no request of a deleted book', async () => {
        const source = await made()
        const copy = await made({ copyFrom: source.id, copyKinds: ['accounts'] })
        const request = (await server.records.get(BOOKS, copy.id))?.create_request
        expect(request).toContain(source.id)
        const read = (await rows(await owner(), BOOKS)).find(row => row.id === copy.id)
        expect(read).toBeDefined()
        expect(JSON.stringify(read)).not.toContain(source.id)
        await deleteBook(await owner(), copy.id)
        const entries = (await rows(await owner(), 'core/audit_logs')).filter(
            entry => entry.resource_id === copy.id
        )
        expect(entries.map(entry => entry.verb)).toContain('deleted')
        expect(JSON.stringify(entries)).not.toContain(source.id)
    })

    describe('who may call', () => {
        const calls: Record<string, (client: Client) => Promise<unknown>> = {
            'books.createBook': client => create(client, newBook()),
            'books.deleteBook': async client =>
                deleteBook(client, String((await seedBook('third')).id)),
        }

        test('each function has a case here', () => {
            const source = readFileSync(new URL('./rpc.ts', import.meta.url), 'utf8')
            const defined = [...source.matchAll(/rpc\.define\(\s*'([^']+)'/g)].map(([, n]) => n)
            // The functions of the ledger have their cases in `ledger-access.test.ts`
            const ledger = [
                'books.openingEquityAccount',
                // Its cases are in `party-balance.test.ts`: it reads only
                'books.partyBalance',
                'books.postEntry',
                'books.rebuildBalances',
                'books.reverseEntry',
                'books.voidEntry',
            ]
            expect([...Object.keys(calls), ...ledger].sort()).toEqual(defined.sort())
        })

        test.each(
            Object.entries(calls)
        )('%s refuses an admin of a book, a reader and a guest', async (_, call) => {
            for (const name of ['manager', 'reader', 'guest'] as const) {
                await expect(call(await person(name)), name).rejects.toMatchObject(noAccess)
            }
        })

        test.each(
            Object.entries(calls)
        )('%s refuses an admin of the books with read-only access', async (_, call) => {
            const user = await clients.signIn('member')
            const admin = await owner()
            const grant = { id: newId(), user: user.id }
            await insert(admin, ADMINS, grant)
            const level = { id: newId(), user: user.id, pkg: 'books', access: 'readonly' }
            await insert(admin, LEVELS, level)
            await expect(call(user)).rejects.toMatchObject(noAccess)
            await remove(admin, LEVELS, level.id)
            await remove(admin, ADMINS, grant.id)
        })
    })

    // The seed takes these numbers with `allocateNumber`, with the cases that no post makes
    describe('the numbers of a book', () => {
        const sequenceOf = async (slug: string, docType: string) => {
            const book = String((await seedBook(slug)).id)
            const found = await ofBook(await owner(), SEQUENCES, book)
            return found.find(row => row.doc_type === docType) as Row
        }

        test('are given one after the other, with the prefix', async () => {
            const book = String((await seedBook('third')).id)
            const [settings] = await ofBook(await owner(), SETTINGS, book)
            expect(JSON.parse(String(settings?.default_customer_message))).toEqual({
                taken: [
                    { sequence: 1001, number: '1001' },
                    { sequence: 1002, number: '1002' },
                    { sequence: 1, number: 'TR-1' },
                ],
                unknown: 'books has no number sequence for no_such_doc_type',
            })
        })

        test('a refused transaction takes no number', async () => {
            expect(await sequenceOf('third', 'journal')).toMatchObject({ next_number: 1 })
        })

        test('a sequence does not go back below a used number', async () => {
            const admin = await owner()
            const id = String((await sequenceOf('third', 'invoice')).id)
            await expect(update(admin, SEQUENCES, id, { next_number: 1002 })).rejects.toMatchObject(
                rejected(
                    'sequence_used',
                    'Numbers up to 1002 are already used. The next number must be 1003 or higher.',
                    'next_number'
                )
            )
            await update(admin, SEQUENCES, id, { next_number: 5000 })
            await update(admin, SEQUENCES, id, { next_number: 1003, prefix: 'IN-' })
        })

        test('each book has its own numbers', async () => {
            const id = String((await sequenceOf('second', 'invoice')).id)
            await update(await owner(), SEQUENCES, id, { next_number: 2 })
        })
    })

    describe('a close-date override', () => {
        const override = async (expires_at: number) => ({
            id: newId(),
            book: String((await seedBook('main')).id),
            user: (await person('keeper')).id,
            reason: 'A late bill',
            expires_at,
        })
        const inAnHour = () => Date.now() + 3_600_000

        test('must expire in the future', async () => {
            await expect(
                insert(await owner(), OVERRIDES, await override(Date.now() - 1_000))
            ).rejects.toMatchObject(
                rejected('override_expired', 'A close-date override must expire in the future.')
            )
        })

        test('can be shortened and revoked, and not extended', async () => {
            const admin = await owner()
            const row = await insert(admin, OVERRIDES, await override(inAnHour()))
            const set = (expires_at: number) =>
                admin.connection.write(
                    [{ op: 'update', collection: OVERRIDES, id: row.id, set: { expires_at } }],
                    { jsonFields: new Set(['expires_at']) }
                )
            await expect(set(inAnHour() + 60_000)).rejects.toMatchObject(
                rejected(
                    'override_extended',
                    'An override can be shortened or revoked, not extended. Grant a new one instead.'
                )
            )
            await set(Date.now() + 60_000)
            await set(1)
        })

        test('keeps the person who gave it, also against server code', async () => {
            const row = await insert(await owner(), OVERRIDES, await override(inAnHour()))
            await expect(
                server.records.update(OVERRIDES, row.id, { granted_by: null })
            ).rejects.toThrow("Only an override's expiry can change.")
        })
    })

    test('a close date is a real day', async () => {
        const admin = await owner()
        const book = String((await seedBook('main')).id)
        const [settings] = await ofBook(admin, SETTINGS, book)
        await expect(
            update(admin, SETTINGS, String(settings?.id), { close_date: '2030-02-30' })
        ).rejects.toMatchObject(rejected('field_limit', 'Enter a date.', 'close_date'))
        await update(admin, SETTINGS, String(settings?.id), { close_date: '2030-02-28' })
    })
})
