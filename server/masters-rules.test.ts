// The schema and the rules of customers, vendors, contacts, products and sales tax. No client creates or changes such a
// row yet: the hooks that check, normalize and key a row are not there

import { connect, newId, type Row, type SubscriptionQuery } from '@ferrobase/client'
import {
    type Client,
    denied,
    insert,
    remove,
    rows,
    settleJobs,
    startCoreServer,
    startWithJobs,
    type TestServer,
    unseen,
    update,
} from '@tinycld/core/server-test-helpers'
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest'
import schema from '../schema'
import { EXEMPTION_REASON_KEYS } from '../shared/exemption-reasons'
import { PAYMENT_TERM_KEYS } from '../shared/payment-terms'
import { PRODUCT_TYPE_KEYS } from '../shared/product-types'
import { TAX_ID_TYPE_KEYS } from '../shared/tax-id'
import {
    BOOKS_OF_TEST,
    type BookSlug,
    emailOf,
    OWNER,
    type PersonName,
    TEST_ENV,
} from './test-books'
import { accountRow } from './test-ledger'
import {
    agencyRow,
    bundleItemRow,
    componentRow,
    contactRow,
    customerRow,
    productRow,
    rateRow,
    serviceRow,
    vendorRow,
    writeMasters,
} from './test-masters'

const COLLECTIONS = [
    'customers',
    'vendors',
    'party_contacts',
    'products',
    'bundle_items',
    'tax_agencies',
    'tax_rates',
    'tax_rate_components',
] as const
type Name = (typeof COLLECTIONS)[number]
const address = (name: Name) => `books/${name}`

/** A delete of these needs no hook: the database holds each row that another row names. */
const DELETED = [
    'customers',
    'vendors',
    'party_contacts',
    'products',
    'bundle_items',
    'tax_agencies',
] as const satisfies readonly Name[]
/** The delete of a default rate, or of a part of a group, needs the checks of the taxes. */
const KEPT = ['tax_rates', 'tax_rate_components'] as const satisfies readonly Name[]
/** A client creates and changes a row: the hooks of the collection check it. */
const OPEN = [
    'customers',
    'vendors',
    'party_contacts',
    'products',
    'bundle_items',
] as const satisfies readonly Name[]
const CLOSED = [
    'tax_agencies',
    'tax_rates',
    'tax_rate_components',
] as const satisfies readonly Name[]

/** The fields that only server code writes. Each other field is of the client. */
const SERVER_FIELDS: Record<Name, readonly string[]> = {
    customers: ['name_key', 'sort_key'],
    vendors: ['name_key', 'sort_key'],
    party_contacts: ['primary_key'],
    products: [
        'currency',
        'name_key',
        'sort_key',
        'items_note',
        'quantity_on_hand',
        'stock_value',
        'quantity_on_po',
        'low_stock',
    ],
    bundle_items: [],
    tax_agencies: ['name_key'],
    tax_rates: ['name_key', 'default_key', 'items_note'],
    tax_rate_components: [],
}

const CONTACT_FIELDS = ['company', 'first_name', 'last_name', 'email', 'phone', 'mobile']
const PARTY_FIELDS = ['book', 'display_name', ...CONTACT_FIELDS, 'website', 'notes', 'terms']
const PARTY_END = ['code', 'inactive', 'form', 'fields']
const CLIENT_FIELDS: Record<Name, readonly string[]> = {
    customers: [
        ...PARTY_FIELDS,
        ...PARTY_END,
        'billing_address',
        'shipping_address',
        'parent',
        'tax_exempt',
        'exemption_reason',
        'exemption_number',
        'default_tax_rate',
    ],
    vendors: [
        ...PARTY_FIELDS,
        ...PARTY_END,
        'address',
        'account_number',
        'expense_account',
        'track_1099',
        'legal_name',
        'tax_id_type',
        'tax_id',
    ],
    party_contacts: ['book', 'customer', 'vendor', 'name', 'role', 'email', 'phone', 'is_primary'],
    products: [
        'book',
        'type',
        'name',
        'code',
        'vendor_part_no',
        'sales_description',
        'price',
        'income_account',
        'taxable',
        'purchases',
        'purchase_description',
        'cost',
        'expense_account',
        'inactive',
        'form',
        'fields',
        'asset_account',
        'preferred_vendor',
        'reorder_point',
        'opening_quantity',
        'opening_value',
        'opening_date',
    ],
    bundle_items: ['book', 'bundle', 'product', 'quantity', 'position'],
    tax_agencies: ['book', 'name', 'account', 'inactive'],
    tax_rates: ['book', 'type', 'name', 'rate_ppm', 'agency', 'is_default', 'inactive'],
    tax_rate_components: ['book', 'parent', 'rate', 'position'],
}

const fieldsOf = (name: Name) => Object.entries(schema.compiled.collections[name]?.fields ?? {})

describe('the schema of the masters', () => {
    test.each(COLLECTIONS)('%s: a client and the server write these fields', name => {
        const fields = fieldsOf(name)
        const open = fields.filter(([, field]) => field.write === undefined).map(([key]) => key)
        const ofServer = fields.filter(([, field]) => field.write !== undefined).map(([key]) => key)
        expect(open.sort()).toEqual([...CLIENT_FIELDS[name]].sort())
        expect(ofServer.sort()).toEqual([...SERVER_FIELDS[name]].sort())
    })

    test.each(COLLECTIONS)('%s: a client writes only what the server checks', name => {
        const rules = schema.compiled.collections[name]?.rules
        const isOpen = (OPEN as readonly Name[]).includes(name)
        expect([rules?.create !== null, rules?.update !== null]).toEqual([isOpen, isOpen])
        expect(rules?.read).not.toBeNull()
        const isDeleted = (DELETED as readonly Name[]).includes(name)
        expect(rules?.delete !== null).toBe(isDeleted)
    })

    // A hook of the parties and of the products sets these keys, so no write can show that the database holds them too
    test.each([
        ['customers', ['book', 'name_key']],
        ['customers', ['book', 'code']],
        ['vendors', ['book', 'name_key']],
        ['vendors', ['book', 'code']],
        ['party_contacts', ['primary_key']],
        ['products', ['book', 'name_key']],
        ['products', ['book', 'code']],
    ] as const)('%s: the database holds %j one time', (name, fields) => {
        expect(schema.compiled.collections[name]?.indexes).toContainEqual(
            expect.objectContaining({ fields: [...fields], unique: true })
        )
    })

    test('the choices are those of the shared lists', () => {
        const choices = (name: Name, field: string) => {
            const found = schema.compiled.collections[name]?.fields[field]
            return found?.type === 'enum' ? found.values : null
        }
        expect(choices('customers', 'terms')).toEqual(PAYMENT_TERM_KEYS)
        expect(choices('vendors', 'terms')).toEqual(PAYMENT_TERM_KEYS)
        expect(choices('customers', 'exemption_reason')).toEqual(EXEMPTION_REASON_KEYS)
        expect(choices('vendors', 'tax_id_type')).toEqual(TAX_ID_TYPE_KEYS)
        expect(choices('products', 'type')).toEqual(PRODUCT_TYPE_KEYS)
        expect(choices('tax_rates', 'type')).toEqual(['rate', 'group'])
    })

    test('the search has these fields, and never the tax ID', () => {
        const searched = COLLECTIONS.flatMap(name => {
            const search = schema.compiled.collections[name]?.search
            return search ? [[name, search]] : []
        })
        const words = (...fields: string[]) => ({ fields, analyzer: 'words', prefixIndex: true })
        const party = ['code', 'display_name', 'company', 'email', 'phone']
        expect(Object.fromEntries(searched)).toEqual({
            customers: words(...party),
            vendors: words(...party, 'legal_name'),
            products: words('code', 'name', 'vendor_part_no', 'sales_description'),
        })
    })

    // A live query of the rates of the groups of one book reads no other book
    test('the rates of groups have an index on the book', () => {
        const indexes = schema.compiled.collections.tax_rate_components?.indexes ?? []
        expect(indexes.map(index => index.fields.join())).toContain('book')
    })

    test('a delete of a linked row does this to each link', () => {
        const links = COLLECTIONS.flatMap(name =>
            fieldsOf(name).flatMap(([key, field]) =>
                field.type === 'relation'
                    ? [`${name}.${key} ${field.target} ${field.onDelete}`]
                    : []
            )
        )
        expect(links.sort()).toEqual(
            [
                ...COLLECTIONS.map(name => `${name}.book books restrict`),
                'customers.parent customers restrict',
                'customers.default_tax_rate tax_rates restrict',
                'customers.form core/forms restrict',
                'vendors.expense_account accounts restrict',
                'vendors.form core/forms restrict',
                'party_contacts.customer customers cascade',
                'party_contacts.vendor vendors cascade',
                'products.income_account accounts restrict',
                'products.expense_account accounts restrict',
                'products.asset_account accounts restrict',
                'products.preferred_vendor vendors restrict',
                'products.form core/forms restrict',
                'bundle_items.bundle products cascade',
                'bundle_items.product products restrict',
                'tax_agencies.account accounts restrict',
                'tax_rates.agency tax_agencies restrict',
                'tax_rate_components.parent tax_rates cascade',
                'tax_rate_components.rate tax_rates restrict',
            ].sort()
        )
    })
})

let server: TestServer
const clients = new Map<string, Client>()
const books = new Map<BookSlug, string>()
const masters = new Map<BookSlug, Awaited<ReturnType<typeof writeMasters>>>()

async function signedIn(email: string): Promise<Client> {
    const known = clients.get(email)
    if (known !== undefined) return known
    const { id, token } = await server.signInAs(email)
    const url = `${server.url.replace(/^http/, 'ws')}/ws`
    const connection = connect({ url, auth: () => token })
    const client = { id, connection }
    clients.set(email, client)
    await vi.waitFor(() => expect(connection.status()).toBe('open'), { timeout: 5_000 })
    return client
}

const owner = () => signedIn(OWNER)
const person = (name: PersonName | 'owner') =>
    name === 'owner' ? owner() : signedIn(emailOf(name))
const bookId = (slug: BookSlug) => books.get(slug) ?? ''
const seeded = (slug: BookSlug, name: Name) => masters.get(slug)?.[name].id ?? ''
const stored = (name: Name, id: string) => server.records.get(address(name), id)

const create = (collection: string, row: Row) => server.records.create(collection, row)
const accountOf = async (book: string) => {
    const name = `Tax ${newId()}`
    const set = { name, name_key: `:${name}`, full_name: name }
    return (await create('books/accounts', accountRow(book, set))).id
}

/** A row that a write of server code takes, with the rows that it needs. */
const ROW: Record<Name, (book: string) => Promise<Row & { id: string }>> = {
    customers: async book => customerRow(book),
    vendors: async book => vendorRow(book),
    party_contacts: async book => {
        const customer = await create('books/customers', customerRow(book))
        return contactRow(book, { customer: customer.id })
    },
    products: async book => serviceRow(server.records, book),
    bundle_items: async book => {
        const bundle = await create('books/products', productRow(book, { type: 'bundle' }))
        const item = await create('books/products', await serviceRow(server.records, book))
        return bundleItemRow(book, bundle.id, item.id)
    },
    tax_agencies: async book => agencyRow(book, await accountOf(book)),
    tax_rates: async book => rateRow(book),
    tax_rate_components: async book => {
        const group = await create('books/tax_rates', rateRow(book, { type: 'group' }))
        const rate = await create('books/tax_rates', rateRow(book))
        return componentRow(book, group.id, rate.id)
    },
}

/** A new stored row that no other row names. */
async function freshRow(name: Name, slug: BookSlug = 'main') {
    return (await create(address(name), await ROW[name](bookId(slug)))).id
}

/** The ids that a search of this user finds. */
function searched({ connection }: Client, name: Name, text: string): Promise<string[]> {
    const query: SubscriptionQuery = {
        where: null,
        search: { text },
        orderBy: [{ field: 'id', direction: 'asc', nulls: 'last' }],
        limit: 50,
    }
    return new Promise((resolve, reject) => {
        const end = connection.subscribe(address(name), query, {
            onSnapshot(found) {
                resolve(found.map(row => String(row.id)))
                queueMicrotask(() => end())
            },
            onDelta() {},
            onInsert() {},
            onUpdate() {},
            onDelete() {},
            onError: reject,
        })
    })
}

describe('on a server', () => {
    beforeAll(async () => {
        server = await startWithJobs(() => startCoreServer(TEST_ENV))
        const found = await rows(await owner(), 'books/books')
        for (const { slug } of BOOKS_OF_TEST) {
            books.set(slug, String(found.find(row => row.slug === slug)?.id))
            masters.set(slug, await writeMasters(server, bookId(slug)))
        }
    })

    afterAll(async () => {
        for (const { connection } of clients.values()) connection.close()
        await server?.stop()
    })

    const EACH_PERSON = ['guest', 'reader', 'keeper', 'manager', 'books', 'owner'] as const
    // A guest has no access to the package, and its guard answers before the rules
    const noPackage = { code: 'rejected', reason: 'package_no_access' }

    // A row as a client writes it: the server sets the other fields
    async function clientRow(name: Name, slug: BookSlug = 'main') {
        const row = await ROW[name](bookId(slug))
        const ofClient = Object.entries(row).filter(([key]) => !SERVER_FIELDS[name].includes(key))
        return Object.fromEntries(ofClient) as Row & { id: string }
    }
    const CHANGE: Record<(typeof OPEN)[number], Row> = {
        customers: { notes: 'Changed' },
        vendors: { notes: 'Changed' },
        party_contacts: { role: 'Buyer' },
        products: { sales_description: 'Changed' },
        bundle_items: { quantity: 3 },
    }
    const readOnlyBook = { code: 'rejected', reason: 'book_read_only' }

    test.each(OPEN)('%s: a person who may write in the book creates and changes', async name => {
        for (const who of ['guest', 'reader'] as const) {
            const client = await person(who)
            const refusal = who === 'guest' ? noPackage : denied
            const there = await freshRow(name)
            const row = await clientRow(name)
            await expect(insert(client, address(name), row), who).rejects.toMatchObject(refusal)
            await expect(
                update(client, address(name), there, CHANGE[name]),
                who
            ).rejects.toMatchObject(refusal)
        }
        for (const who of ['keeper', 'manager', 'books', 'owner'] as const) {
            const client = await person(who)
            const row = await clientRow(name)
            await insert(client, address(name), row)
            await update(client, address(name), row.id, CHANGE[name])
            expect(await stored(name, row.id), who).toMatchObject(CHANGE[name])
        }
    })

    test.each(OPEN)('%s: a person with no role in a book writes none', async name => {
        const there = await freshRow(name, 'second')
        const keeper = await person('keeper')
        const row = await clientRow(name, 'second')
        await expect(insert(keeper, address(name), row)).rejects.toMatchObject(denied)
        await expect(update(keeper, address(name), there, CHANGE[name])).rejects.toMatchObject(
            unseen
        )
        // The control: a member of that book
        await insert(await person('other'), address(name), row)
        await update(await person('other'), address(name), there, CHANGE[name])
    })

    // `book_access` gives a right that the live rows do not give, as after a change of a role (G135)
    test.each(OPEN)('%s: a person who lost the right writes no row', async name => {
        const reader = await person('reader')
        const access = (await rows(await owner(), 'books/book_access')).find(
            row => row.user === reader.id && row.book === bookId('main')
        )
        const there = await freshRow(name)
        const row = await clientRow(name)
        await server.records.update('books/book_access', String(access?.id), { can_write: true })
        try {
            await expect(insert(reader, address(name), row)).rejects.toMatchObject(readOnlyBook)
            await expect(update(reader, address(name), there, CHANGE[name])).rejects.toMatchObject(
                readOnlyBook
            )
        } finally {
            await server.records.update('books/book_access', String(access?.id), {
                can_write: false,
            })
        }
        await insert(await person('keeper'), address(name), row)
    })

    test.each(CLOSED)('%s: no person creates or changes a row', async name => {
        const there = seeded('main', name)
        const before = await stored(name, there)
        for (const who of EACH_PERSON) {
            const client = await person(who)
            const row = await ROW[name](bookId('main'))
            const refusal = who === 'guest' ? noPackage : denied
            await expect(insert(client, address(name), row), who).rejects.toMatchObject(refusal)
            expect(await stored(name, row.id), who).toBeNull()
            await expect(
                update(client, address(name), there, { book: bookId('main') }),
                who
            ).rejects.toMatchObject(refusal)
            // The control: the same row is a good one
            await create(address(name), row)
        }
        expect(await stored(name, there)).toEqual(before)
    })

    // A bookkeeper of `main` has no row in `second`, and `other` is a member there
    test.each(DELETED)('%s: a person with no role in a book deletes none', async name => {
        const id = await freshRow(name, 'second')
        await expect(remove(await person('keeper'), address(name), id)).rejects.toMatchObject(
            unseen
        )
        expect(await stored(name, id)).not.toBeNull()
        // The control: a member of that book
        await remove(await person('other'), address(name), id)
        expect(await stored(name, id)).toBeNull()
    })

    test.each(DELETED)('%s: a person who may write in the book deletes a row', async name => {
        for (const who of ['guest', 'reader'] as const) {
            const id = await freshRow(name)
            await expect(remove(await person(who), address(name), id), who).rejects.toMatchObject(
                who === 'guest' ? noPackage : denied
            )
            expect(await stored(name, id), who).not.toBeNull()
        }
        for (const who of ['keeper', 'manager', 'books', 'owner'] as const) {
            const id = await freshRow(name)
            await remove(await person(who), address(name), id)
            expect(await stored(name, id), who).toBeNull()
        }
    })

    test.each(KEPT)('%s: no person deletes a row', async name => {
        const id = await freshRow(name)
        for (const who of EACH_PERSON) {
            await expect(remove(await person(who), address(name), id), who).rejects.toMatchObject(
                who === 'guest' ? noPackage : denied
            )
        }
        expect(await stored(name, id)).not.toBeNull()
        await server.records.delete(address(name), id)
    })

    // `book_access` gives a right that the live rows do not give, as after a change of a role (G135)
    test.each(DELETED)('%s: a person who lost the right deletes no row', async name => {
        const reader = await person('reader')
        const access = (await rows(await owner(), 'books/book_access')).find(
            row => row.user === reader.id && row.book === bookId('main')
        )
        const id = await freshRow(name)
        await server.records.update('books/book_access', String(access?.id), { can_write: true })
        try {
            await expect(remove(reader, address(name), id)).rejects.toMatchObject({
                code: 'rejected',
                reason: 'book_read_only',
            })
            expect(await stored(name, id)).not.toBeNull()
        } finally {
            await server.records.update('books/book_access', String(access?.id), {
                can_write: false,
            })
        }
        await remove(await person('keeper'), address(name), id)
    })

    test.each(DELETED)('%s: an archived book takes no delete', async name => {
        const admin = await owner()
        const id = await freshRow(name, 'second')
        await update(admin, 'books/books', bookId('second'), { archived: true })
        // The rows of a person who is no member follow the archive with a job
        await settleJobs(server)
        try {
            for (const who of ['other', 'books', 'owner'] as const) {
                await expect(
                    remove(await person(who), address(name), id),
                    who
                ).rejects.toMatchObject(denied)
            }
        } finally {
            await update(admin, 'books/books', bookId('second'), { archived: false })
            await settleJobs(server)
        }
        await remove(await person('other'), address(name), id)
    })

    test.each(OPEN)('%s: an archived book takes no create and no change', async name => {
        const admin = await owner()
        const there = await freshRow(name, 'second')
        const row = await clientRow(name, 'second')
        await update(admin, 'books/books', bookId('second'), { archived: true })
        await settleJobs(server)
        try {
            for (const who of ['other', 'books', 'owner'] as const) {
                const client = await person(who)
                await expect(insert(client, address(name), row), who).rejects.toMatchObject(denied)
                await expect(
                    update(client, address(name), there, CHANGE[name]),
                    who
                ).rejects.toMatchObject(denied)
            }
        } finally {
            await update(admin, 'books/books', bookId('second'), { archived: false })
            await settleJobs(server)
        }
        await insert(await person('other'), address(name), row)
    })

    test('read-only package access refuses each write', async () => {
        const limited = await person('limited')
        const grant = { id: newId(), user: limited.id, pkg: 'books', access: 'readonly' }
        const readOnly = { code: 'rejected', reason: 'package_read_only' }
        await insert(await owner(), 'core/org_pkg_access', grant)
        try {
            for (const name of COLLECTIONS) {
                const id = await freshRow(name)
                const row = await ROW[name](bookId('main'))
                await expect(insert(limited, address(name), row), name).rejects.toMatchObject(
                    readOnly
                )
                await expect(remove(limited, address(name), id), name).rejects.toMatchObject(
                    readOnly
                )
                await expect(
                    update(limited, address(name), id, { book: bookId('main') }),
                    name
                ).rejects.toMatchObject(readOnly)
                expect(await stored(name, id), name).not.toBeNull()
            }
        } finally {
            await remove(await owner(), 'core/org_pkg_access', grant.id)
        }
    })

    test('a reader of two books gets no row of a third book, also by a search', async () => {
        const reader = await person('reader')
        const member = { id: newId(), book: bookId('third'), user: reader.id, role: 'read_only' }
        await insert(await owner(), 'books/book_members', member)
        for (const name of COLLECTIONS) {
            const found = new Set((await rows(reader, address(name))).map(row => row.book))
            expect(found, name).toEqual(new Set([bookId('main'), bookId('third')]))
        }
        // Each seeded name starts with one of these words
        const terms = { customers: 'Aspen', vendors: 'Aspen', products: 'Aspen' } as const
        for (const [name, text] of Object.entries(terms) as [keyof typeof terms, string][]) {
            const ids = await searched(reader, name, text)
            expect(ids, name).toContain(seeded('main', name))
            expect(ids, name).toContain(seeded('third', name))
            expect(ids, name).not.toContain(seeded('second', name))
            expect(await searched(await owner(), name, text), name).toContain(
                seeded('second', name)
            )
        }
    })

    // The field, a value past its limit, and the start of the refusal
    const PAST_LIMIT: Record<Name, [string, string | number, string]> = {
        customers: ['display_name', 'x'.repeat(201), 'Use at most 200 characters.'],
        vendors: ['account_number', 'x'.repeat(101), 'Use at most 100 characters.'],
        party_contacts: ['role', 'x'.repeat(101), 'Use at most 100 characters.'],
        products: ['price', -1, 'Enter an amount of zero or more.'],
        bundle_items: ['quantity', 0, 'Enter a quantity above 0 with at most 2 decimals.'],
        tax_agencies: ['name', 'x'.repeat(201), 'Use at most 200 characters.'],
        tax_rates: ['rate_ppm', 1_000_001, 'Enter a rate from 0% to 100%.'],
        tax_rate_components: ['position', -1, 'Enter a position of zero or more.'],
    }

    // The refusal of a write of server code has its message only
    test.each(COLLECTIONS)('%s: a value past its limit is refused', async name => {
        const [field, value, message] = PAST_LIMIT[name]
        const row = await ROW[name](bookId('main'))
        await expect(create(address(name), { ...row, [field]: value })).rejects.toThrow(message)
        await create(address(name), row)
        await expect(
            server.records.update(address(name), row.id, { [field]: value })
        ).rejects.toThrow(message)
    })

    describe('the keys', () => {
        // The refusal names the fields of the unique index
        const clash = (fields: string) =>
            `another row holds this value of the unique fields ${fields}`

        test.each([
            ['tax_agencies', 'name_key', 'book, name_key'],
            ['tax_rates', 'name_key', 'book, name_key'],
        ] as const)('%s: one row of a book holds a %s', async (name, field, index) => {
            const value = newId().slice(-12)
            const row = await ROW[name](bookId('main'))
            await create(address(name), { ...row, [field]: value })
            const next = await ROW[name](bookId('main'))
            await expect(create(address(name), { ...next, [field]: value })).rejects.toThrow(
                clash(index)
            )
            const inOther = await ROW[name](bookId('second'))
            await create(address(name), { ...inOther, [field]: value })
        })

        test('one default rate for a book', async () => {
            const book = bookId('main')
            const name = 'tax_rates'
            const key = newId()
            await create(address(name), { ...(await ROW[name](book)), default_key: key })
            const next = { ...(await ROW[name](book)), default_key: key }
            await expect(create(address(name), next)).rejects.toThrow(clash('default_key'))
            await create(address(name), await ROW[name](book))
        })

        test('a group has a rate one time', async () => {
            const row = await ROW.tax_rate_components(bookId('main'))
            await create(address('tax_rate_components'), row)
            await expect(
                create(address('tax_rate_components'), { ...row, id: newId() })
            ).rejects.toThrow(clash('parent, rate'))
        })
    })
})
