// Customers, vendors and their contacts: the checks of each write, the keys and the codes that the server sets, and
// the log

import { connect, newId, type Row, type SubscriptionQuery } from '@ferrobase/client'
import { type Client, insert, remove, rows, update } from '@tinycld/core/server-test-helpers'
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest'
import schema from '../schema'
import { EXEMPTION_REASON_KEYS } from '../shared/exemption-reasons'
import { customerHost, vendorHost } from '../shared/form-hosts'
import { nameKey, sortName } from '../shared/name-keys'
import { startWithDatabase } from '../tests/ledger-world'
import { emailOf, OWNER, type PersonName } from './test-books'
import { accountRow } from './test-ledger'
import { ownRateRow, serviceRow, writeGroup } from './test-masters'

const CUSTOMERS = 'books/customers'
const VENDORS = 'books/vendors'
const CONTACTS = 'books/party_contacts'

let world: Awaited<ReturnType<typeof startWithDatabase>>
let server: typeof world.server
const clients = new Map<string, Client>()
let main = ''
let second = ''
let third = ''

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
const person = (name: PersonName) => signedIn(emailOf(name))

const refused = (reason: string, message: string, field?: string) => ({
    code: 'rejected',
    reason,
    message,
    ...(field && { field }),
})
const invalid = (message: string, field: string) => refused('party_invalid', message, field)
const fixed = (field: string) => ({ code: 'rejected', reason: 'field_fixed', field })
const otherBook = (field: string) => ({ code: 'rejected', reason: 'book_link', field })

// A name and a code of a test belong to one test only
const word = () => `N${newId().slice(-14)}`

const customer = (set: Row = {}) => ({ id: newId(), book: main, display_name: word(), ...set })
const vendor = (set: Row = {}) => ({ id: newId(), book: main, display_name: word(), ...set })

const add = async (address: string, row: Row & { id: string }) => {
    await insert(await owner(), address, row)
    return row.id
}
const addCustomer = (set: Row = {}) => add(CUSTOMERS, customer(set))
const addVendor = (set: Row = {}) => add(VENDORS, vendor(set))
const addContact = (set: Row) => add(CONTACTS, { id: newId(), book: main, name: 'Ada', ...set })

const change = async (address: string, id: string, set: Row) =>
    update(await owner(), address, id, set)
const changeCustomer = (id: string, set: Row) => change(CUSTOMERS, id, set)
const changeVendor = (id: string, set: Row) => change(VENDORS, id, set)
const drop = async (address: string, id: string) => remove(await owner(), address, id)
const stored = async (address: string, id: string) =>
    (await server.records.get(address, id)) as Row | null

async function accountOf(type: string, detail: string, book = main, set: Row = {}) {
    const name = word()
    const row = accountRow(book, { name, type, detail_type: detail, ...set })
    return (await server.records.create('books/accounts', row)).id
}

const logs = async () => rows(await owner(), 'core/audit_logs')
const logOf = async (resource: string) => (await logs()).filter(row => row.resource_id === resource)

/** Many rows in one write of the owner. */
async function addAll(address: string, all: Row[]) {
    const { connection } = await owner()
    await connection.write(all.map(row => ({ op: 'insert', collection: address, row })))
}

async function inBatches(address: string, all: Row[], size: number) {
    for (let at = 0; at < all.length; at += size) {
        await addAll(address, all.slice(at, at + size))
    }
}

/** `CUST`, `CUST-2` and so on, up to the number `to`. */
const custCodes = (to: number) =>
    Array.from({ length: to }, (_, at) => (at === 0 ? 'CUST' : `CUST-${at + 1}`))

/**
 * Customers that have these codes, written to the database file: many rows that a test needs and does not test. No hook
 * runs and no entry of the log is written, so the keys are made here as the server makes them.
 */
function seedCustomers(book: string, codes: string[]) {
    world.open(database => {
        const statement = database.prepare(
            `INSERT INTO books_customers (id, book, display_name, code, name_key, sort_key)
             VALUES (?, ?, ?, ?, ?, ?)`
        )
        database.exec('BEGIN')
        for (const code of codes) {
            const id = newId()
            const name = `Seeded ${id}`
            statement.run(id, book, name, code, `:${nameKey(name)}`, `${sortName(name)}\u001f${id}`)
        }
        database.exec('COMMIT')
    })
}

const codesOf = async (book: string) =>
    (await rows(await owner(), CUSTOMERS))
        .filter(row => row.book === book)
        .map(row => String(row.code))

beforeAll(async () => {
    world = await startWithDatabase()
    server = world.server
    for (const book of await rows(await owner(), 'books/books')) {
        if (book.slug === 'main') main = String(book.id)
        if (book.slug === 'second') second = String(book.id)
        if (book.slug === 'third') third = String(book.id)
    }
})

afterAll(async () => {
    for (const { connection } of clients.values()) connection.close()
    await world?.stop()
})

const KINDS = [
    [
        'customer',
        CUSTOMERS,
        customer,
        (name: string) => `A customer named “${name}” already exists here.`,
    ],
    ['vendor', VENDORS, vendor, (name: string) => `A vendor named “${name}” already exists.`],
] as const

describe.each(KINDS)('the name of a %s', (_, address, row, taken) => {
    test('is stored trimmed, and is not blank', async () => {
        const name = word()
        const id = await add(address, row({ display_name: `  ${name}  ` }))
        expect((await stored(address, id))?.display_name).toBe(name)
        const blank = invalid('Enter a name.', 'display_name')
        await expect(add(address, row({ display_name: '   ' }))).rejects.toMatchObject(blank)
        await expect(change(address, id, { display_name: ' ' })).rejects.toMatchObject(blank)
    })

    // Zero width space, word joiner, Hangul filler, a combining mark alone
    test.each([
        '\u200B',
        ' \u2060 ',
        '\u3164',
        '\u0301',
    ])('that nobody sees, %j, is blank', async name => {
        await expect(add(address, row({ display_name: name }))).rejects.toMatchObject(
            invalid('Enter a name.', 'display_name')
        )
    })

    test.each([
        ['in another case', 'Acme', 'ACME'],
        ['with other letters', 'Ärzte', 'ärzte'],
        ['composed in another way', '\u00C4pfel', 'A\u0308pfel'],
        ['with the full fold', 'Straße', 'STRASSE'],
        ['in Cherokee', '\u13E3\u13F0', '\uABB3\u13F8'],
    ])('is taken %s', async (_, first, other) => {
        const tag = word()
        await add(address, row({ display_name: `${first} ${tag}` }))
        const second = `${other} ${tag}`
        await expect(add(address, row({ display_name: second }))).rejects.toMatchObject(
            refused('party_name', taken(second), 'display_name')
        )
    })

    test('is taken also at a rename, and a change of its case is not', async () => {
        const [one, two] = [word(), word()]
        await add(address, row({ display_name: one }))
        const id = await add(address, row({ display_name: two }))
        await expect(
            change(address, id, { display_name: one.toLowerCase() })
        ).rejects.toMatchObject(refused('party_name', taken(one.toLowerCase()), 'display_name'))
        await change(address, id, { display_name: two.toUpperCase() })
        expect((await stored(address, id))?.display_name).toBe(two.toUpperCase())
    })

    test('is free in each book: no refusal names a record of another book', async () => {
        const name = word()
        await add(address, row({ display_name: name }))
        await add(address, row({ display_name: name, book: second }))
    })

    test('goes to one of two writes at one time', async () => {
        const name = word()
        const both = await Promise.allSettled([
            add(address, row({ display_name: name })),
            add(address, row({ display_name: name })),
        ])
        expect(both.map(result => result.status).sort()).toEqual(['fulfilled', 'rejected'])
        expect(both.find(result => result.status === 'rejected')).toMatchObject({
            reason: { message: taken(name) },
        })
    })

    test('can have control characters, and its place in the list has none', async () => {
        const name = `${word()}\u001f\u001e\tx`
        const id = await add(address, row({ display_name: name }))
        const sortKey = String((await stored(address, id))?.sort_key)
        expect(sortKey).toBe(`${name.replace(/\p{Cc}/gu, '').toLowerCase()}\u001f${id}`)
    })
})

describe('the keys of a party', () => {
    test('are set by the server', async () => {
        const id = await addCustomer({ display_name: '  Émile Ärzte  ' })
        expect(await stored(CUSTOMERS, id)).toMatchObject({
            name_key: ':émile ärzte',
            sort_key: `emile arzte\u001f${id}`,
        })
        const other = await addVendor({ display_name: 'Émile' })
        expect(await stored(VENDORS, other)).toMatchObject({
            name_key: 'émile',
            sort_key: `emile\u001f${other}`,
        })
    })

    test('of a sub-customer start with those of its parent', async () => {
        const parent = await addCustomer()
        const name = word()
        const id = await addCustomer({ display_name: name, parent })
        const above = String((await stored(CUSTOMERS, parent))?.sort_key)
        expect(await stored(CUSTOMERS, id)).toMatchObject({
            name_key: `${parent}:${name.toLowerCase()}`,
            sort_key: `${above}\u001e${name.toLowerCase()}\u001f${id}`,
        })
    })

    // A name with a colon cannot be the key of a sub-customer of another
    test('of a top-level name with a colon is no key of a sub-customer', async () => {
        const parent = await addCustomer()
        const name = word()
        await addCustomer({ display_name: name, parent })
        await addCustomer({ display_name: `${parent}:${name}` })
    })

    test('order sub-customers below their parent, also after a rename of the parent', async () => {
        const tag = word()
        const alder = await addCustomer({ display_name: `${tag} Alder` })
        await addCustomer({ display_name: `${tag} Alder Farms` })
        await addCustomer({ display_name: `${tag} Birch` })
        const zeta = await addCustomer({ display_name: `${tag} Zeta Annex`, parent: alder })
        await addCustomer({ display_name: `${tag} beta annex`, parent: alder })
        const order = async () =>
            (await rows(await owner(), CUSTOMERS))
                .filter(row => String(row.display_name).startsWith(tag))
                .sort((a, b) => Buffer.compare(bytes(a.sort_key), bytes(b.sort_key)))
                .map(row => String(row.display_name).slice(tag.length + 1))
        expect(await order()).toEqual(['Alder', 'beta annex', 'Zeta Annex', 'Alder Farms', 'Birch'])

        // An emoji is one character for the database and two for JavaScript
        await changeCustomer(alder, { display_name: `${tag} 😀 Zinc` })
        expect(await order()).toEqual([
            'Alder Farms',
            'Birch',
            '😀 Zinc',
            'beta annex',
            'Zeta Annex',
        ])
        const above = String((await stored(CUSTOMERS, alder))?.sort_key)
        expect((await stored(CUSTOMERS, zeta))?.sort_key).toBe(
            `${above}\u001e${tag.toLowerCase()} zeta annex\u001f${zeta}`
        )
        // And once more, from a name with an emoji
        await changeCustomer(alder, { display_name: `${tag} Alder` })
        expect(await order()).toEqual(['Alder', 'beta annex', 'Zeta Annex', 'Alder Farms', 'Birch'])
    })

    test('of 1,000 sub-customers move with their parent, with one entry of the log', async () => {
        const parent = await addCustomer()
        const subs = Array.from({ length: 1000 }, () => customer({ parent }))
        for (const sub of subs) await server.records.create(CUSTOMERS, sub)
        const before = (await logs()).length
        const name = word()
        await changeCustomer(parent, { display_name: name })
        expect((await logs()).length - before).toBe(1)
        const above = String((await stored(CUSTOMERS, parent))?.sort_key)
        const moved = (await rows(await owner(), CUSTOMERS)).filter(row => row.parent === parent)
        expect(moved).toHaveLength(1000)
        expect(moved.filter(row => !String(row.sort_key).startsWith(`${above}\u001e`))).toEqual([])
    })
})

const bytes = (key: unknown) => Buffer.from(String(key))

describe('the parent of a customer', () => {
    test('is a top-level customer of the book, and not the customer itself', async () => {
        const top = await addCustomer()
        const sub = await addCustomer({ parent: top })
        const elsewhere = await addCustomer({ book: second })
        await expect(addCustomer({ parent: newId() })).rejects.toMatchObject(
            invalid('The parent customer does not exist.', 'parent')
        )
        await expect(addCustomer({ parent: sub })).rejects.toMatchObject(
            invalid('A sub-customer cannot have sub-customers of its own.', 'parent')
        )
        await expect(changeCustomer(top, { parent: top })).rejects.toMatchObject(
            invalid('A customer cannot be its own parent.', 'parent')
        )
        await expect(addCustomer({ parent: elsewhere })).rejects.toMatchObject(otherBook('parent'))
        const other = await addCustomer()
        await expect(changeCustomer(top, { parent: other })).rejects.toMatchObject(
            invalid('A customer with sub-customers cannot be a sub-customer.', 'parent')
        )
        // The control: a customer with none gets a parent, and moves to another
        const moved = await addCustomer()
        await changeCustomer(moved, { parent: top })
        await changeCustomer(moved, { parent: other })
        await changeCustomer(moved, { parent: null })
    })

    test('gives no depth of three, also by two moves in one write', async () => {
        const [a, b, c] = [await addCustomer(), await addCustomer(), await addCustomer()]
        const { connection } = await owner()
        const move = (id: string, parent: string) =>
            ({ op: 'update', collection: CUSTOMERS, id, set: { parent } }) as const
        await expect(connection.write([move(a, b), move(b, c)])).rejects.toMatchObject({
            code: 'rejected',
            field: 'parent',
        })
        await expect(connection.write([move(b, c), move(a, b)])).rejects.toMatchObject({
            code: 'rejected',
            field: 'parent',
        })
        expect((await stored(CUSTOMERS, a))?.parent).toBeNull()
        expect((await stored(CUSTOMERS, b))?.parent).toBeNull()
    })

    test('is moved to with the names below it: a taken name is refused', async () => {
        const [p1, p2] = [await addCustomer(), await addCustomer()]
        const name = word()
        await addCustomer({ display_name: name.toLowerCase(), parent: p2 })
        const id = await addCustomer({ display_name: name, parent: p1 })
        await expect(changeCustomer(id, { parent: p2 })).rejects.toMatchObject(
            refused('party_name', `A customer named “${name}” already exists here.`, 'display_name')
        )
        expect((await stored(CUSTOMERS, id))?.parent).toBe(p1)
    })

    test('is active when an active customer comes below it', async () => {
        const closed = await addCustomer({ inactive: true })
        const inactive = invalid('The parent customer is inactive.', 'parent')
        await expect(addCustomer({ parent: closed })).rejects.toMatchObject(inactive)
        const other = await addCustomer()
        await expect(changeCustomer(other, { parent: closed })).rejects.toMatchObject(inactive)
        await addCustomer({ parent: closed, inactive: true })
    })

    test('waits for its sub-customers, and they wait for it', async () => {
        const top = await addCustomer()
        const one = await addCustomer({ parent: top })
        const two = await addCustomer({ parent: top })
        const waits = (message: string) => ({ code: 'rejected', message })
        await expect(changeCustomer(top, { inactive: true })).rejects.toMatchObject(
            waits('This customer has 2 active sub-customers.')
        )
        await changeCustomer(one, { inactive: true })
        await expect(changeCustomer(top, { inactive: true })).rejects.toMatchObject(
            waits('This customer has 1 active sub-customer.')
        )
        await changeCustomer(two, { inactive: true })
        await changeCustomer(top, { inactive: true })
        const first = changeCustomer(one, { inactive: false })
        await expect(first).rejects.toMatchObject(waits('Make the parent customer active first.'))
        await expect(first).rejects.not.toHaveProperty('field', 'parent')
        // A move to another inactive parent is refused on the parent
        const closed = await addCustomer({ inactive: true })
        await expect(
            changeCustomer(one, { parent: closed, inactive: false })
        ).rejects.toMatchObject(invalid('The parent customer is inactive.', 'parent'))
        await changeCustomer(top, { inactive: false })
        await changeCustomer(one, { inactive: false })
    })

    test('is not deleted while it has one', async () => {
        const top = await addCustomer()
        const sub = await addCustomer({ parent: top, inactive: true })
        await expect(drop(CUSTOMERS, top)).rejects.toMatchObject({
            code: 'rejected',
            message: 'This customer has sub-customers, so it cannot be deleted.',
        })
        await drop(CUSTOMERS, sub)
        await drop(CUSTOMERS, top)
        expect(await stored(CUSTOMERS, top)).toBeNull()
    })
})

const ADDRESS = {
    line1: '1450 Waterfront Avenue',
    line2: 'Suite 300',
    city: 'Seattle',
    region: 'WA',
    postal_code: '98101',
    country: 'US',
}
const ADDRESS_SHAPE =
    'An address has only street, street line 2, city, state or region, postal code and country, each at most 200 characters.'

describe('the address, the email and the web address', () => {
    const fields = [
        [CUSTOMERS, customer, 'billing_address'],
        [CUSTOMERS, customer, 'shipping_address'],
        [VENDORS, vendor, 'address'],
    ] as const

    test.each(fields)('%s takes the six texts in %#', async (address, row, field) => {
        const full = Object.fromEntries(Object.keys(ADDRESS).map(part => [part, '😀'.repeat(200)]))
        await add(address, row({ [field]: null }))
        const id = await add(address, row({ [field]: full }))
        expect((await stored(address, id))?.[field]).toEqual(full)
        for (const bad of [
            { ...ADDRESS, county: 'King' },
            { ...ADDRESS, postal_code: 98101 },
            { ...ADDRESS, city: 'x'.repeat(201) },
        ]) {
            await expect(add(address, row({ [field]: bad }))).rejects.toMatchObject(
                invalid(ADDRESS_SHAPE, field)
            )
            await expect(change(address, id, { [field]: bad })).rejects.toMatchObject(
                invalid(ADDRESS_SHAPE, field)
            )
        }
    })

    const EMAIL = 'Enter a valid email address'
    const WEB = 'Enter a web address.'

    test.each([
        [CUSTOMERS, customer],
        [VENDORS, vendor],
    ] as const)('%s checks both', async (address, row) => {
        const id = await add(address, row({ email: 'ada@example.com', website: 'example.com' }))
        await expect(add(address, row({ email: 'x' }))).rejects.toMatchObject(
            invalid(EMAIL, 'email')
        )
        await expect(change(address, id, { website: 'not a url' })).rejects.toMatchObject(
            invalid(WEB, 'website')
        )
        await change(address, id, { email: '', website: '' })
    })

    test('a contact has its email checked', async () => {
        const party = await addCustomer()
        await expect(addContact({ customer: party, email: 'x' })).rejects.toMatchObject(
            invalid(EMAIL, 'email')
        )
    })
})

describe('the sales tax of a customer', () => {
    const rate = async (set: Row = {}, book = main) =>
        (
            await server.records.create(
                'books/tax_rates',
                await ownRateRow(server.records, book, set)
            )
        ).id

    test('needs a reason for an exempt customer', async () => {
        const reason = invalid('Choose an exemption reason.', 'exemption_reason')
        await expect(addCustomer({ tax_exempt: true })).rejects.toMatchObject(reason)
        const id = await addCustomer({ tax_exempt: true, exemption_reason: 'resale' })
        await expect(changeCustomer(id, { exemption_reason: null })).rejects.toMatchObject(reason)
    })

    test.each([null, ...EXEMPTION_REASON_KEYS])('takes the reason %j', async reason => {
        const id = await addCustomer({ exemption_reason: reason })
        expect((await stored(CUSTOMERS, id))?.exemption_reason).toBe(reason)
    })

    test('checks a default that the write sets or changes', async () => {
        const closed = await rate({ inactive: true })
        const elsewhere = await rate({}, second)
        const field = 'default_tax_rate'
        await expect(addCustomer({ default_tax_rate: newId() })).rejects.toMatchObject(
            invalid('The default sales tax does not exist.', field)
        )
        await expect(addCustomer({ default_tax_rate: closed })).rejects.toMatchObject(
            invalid('The default sales tax is inactive.', field)
        )
        await expect(addCustomer({ default_tax_rate: elsewhere })).rejects.toMatchObject(
            otherBook(field)
        )
        const parts = [await rate(), await rate()]
        const group = (await writeGroup(server, main, parts)).group.id
        const id = await addCustomer({ default_tax_rate: group })
        // A default that became inactive stays
        await server.records.update('books/tax_rates', group, { inactive: true })
        await changeCustomer(id, { display_name: word() })
        await expect(changeCustomer(id, { default_tax_rate: closed })).rejects.toMatchObject(
            invalid('The default sales tax is inactive.', field)
        )
    })
})

const SHAPE =
    'A code is 2 to 15 capital letters, digits or dashes, and starts with a letter or digit.'

describe('the code', () => {
    const codeOf = async (address: string, id: string) => (await stored(address, id))?.code
    const badCode = (message: string) => refused('party_code', message, 'code')

    test('comes from the name, with a number when it is taken, for a sub-customer too', async () => {
        const first = await addCustomer({ display_name: 'Aspen Ridge Dental' })
        const other = await addCustomer({ display_name: 'Acme Rental Depot' })
        const sub = await addCustomer({ display_name: 'A R D', parent: first })
        expect(await codeOf(CUSTOMERS, first)).toBe('ARD')
        expect(await codeOf(CUSTOMERS, other)).toBe('ARD-2')
        expect(await codeOf(CUSTOMERS, sub)).toBe('ARD-3')
        // A vendor and a customer can have one code, and so can two books
        const same = await addVendor({ display_name: 'Aspen Ridge Dental' })
        expect(await codeOf(VENDORS, same)).toBe('ARD')
        const far = await addCustomer({ display_name: 'Aspen Ridge Dental', book: second })
        expect(await codeOf(CUSTOMERS, far)).toBe('ARD')
    })

    test('has the base of its kind when the name gives none', async () => {
        const book = second
        const a = await addCustomer({ display_name: '李明', book })
        const b = await addCustomer({ display_name: 'New', book })
        const c = await addVendor({ display_name: '李明', book })
        expect(await codeOf(CUSTOMERS, a)).toBe('CUST')
        expect(await codeOf(CUSTOMERS, b)).toBe('CUST-2')
        expect(await codeOf(VENDORS, c)).toBe('VEND')
    })

    test('that a person types is trimmed, in capitals, checked and free', async () => {
        const id = await addCustomer({ code: '  asp-1 ' })
        expect(await codeOf(CUSTOMERS, id)).toBe('ASP-1')
        for (const code of ['A', '-AB', 'A B', 'VERYLONGSINGLEWX', 'A_B']) {
            await expect(addCustomer({ code }), code).rejects.toMatchObject(badCode(SHAPE))
        }
        await expect(addCustomer({ code: 'new' })).rejects.toMatchObject(
            badCode('NEW cannot be a code.')
        )
        const taken = 'Another customer has the code ASP-1.'
        await expect(addCustomer({ code: 'asp-1' })).rejects.toMatchObject(badCode(taken))
        const other = await addCustomer()
        await expect(changeCustomer(other, { code: 'ASP-1' })).rejects.toMatchObject(badCode(taken))
        await expect(addVendor({ code: 'ASP-1' })).resolves.toBeDefined()
        await expect(addVendor({ code: 'asp-1' })).rejects.toMatchObject(
            badCode('Another vendor has the code ASP-1.')
        )
        await changeCustomer(id, { code: 'asp-1' })
        await changeCustomer(id, { code: 'ASPEN' })
        expect(await codeOf(CUSTOMERS, id)).toBe('ASPEN')
        // Free in each book
        await addCustomer({ code: 'ASPEN', book: second })
    })

    // Only the letters A to Z get capitals: these would come out as `SS1`, `FIX` and `AI`
    test.each(['ß1', 'ﬁx', 'aı'])('is not %j', async code => {
        await expect(addCustomer({ code })).rejects.toMatchObject(badCode(SHAPE))
    })

    test('is made again when an update empties it', async () => {
        const id = await addCustomer({ display_name: `Kite ${word()} Lane` })
        await changeCustomer(id, { code: '', display_name: 'Bright Smile' })
        expect(await codeOf(CUSTOMERS, id)).toBe('BS')
        // Its own code is not taken
        await changeCustomer(id, { code: null })
        expect(await codeOf(CUSTOMERS, id)).toBe('BS')
    })

    test('of a long name loses its end to make room for the number', async () => {
        const codes: unknown[] = []
        for (const end of ['a', 'b', 'c']) {
            const id = await addCustomer({ display_name: `Verylongsinglewordname${end}` })
            codes.push(await codeOf(CUSTOMERS, id))
        }
        expect(codes).toEqual(['VERYLONGSINGLEW', 'VERYLONGSINGL-2', 'VERYLONGSINGL-3'])
    })

    // Above -999 a code does not start as the others do
    test('above 999 is free too', async () => {
        const name = 'Extraordinarilylongname'
        const base = 'EXTRAORDINARILY'
        const taken = [
            base,
            ...Array.from({ length: 998 }, (_, at) => {
                const suffix = `-${at + 2}`
                return `${base.slice(0, 15 - suffix.length)}${suffix}`
            }),
            `${base.slice(0, 10)}-1000`,
        ]
        for (const code of taken) {
            await server.records.create(CUSTOMERS, customer({ code }))
        }
        const id = await addCustomer({ display_name: name })
        expect(await codeOf(CUSTOMERS, id)).toBe(`${base.slice(0, 10)}-1001`)
    })

    // As a text, `CUST-999` is after `CUST-1000`
    test('after CUST-999 is CUST-1000, then CUST-1001', async () => {
        seedCustomers(third, custCodes(999))
        const codes: unknown[] = []
        for (const name of ['李明', '王芳']) {
            const id = await addCustomer({ display_name: name, book: third })
            codes.push(await codeOf(CUSTOMERS, id))
        }
        expect(codes).toEqual(['CUST-1000', 'CUST-1001'])
    })

    test('of 1,200 names with the base CUST is one of 1,200', async () => {
        // Earlier tests have some of the codes. Two more stay free, on both sides of four digits
        const gaps = ['CUST-7', 'CUST-1000']
        const taken = new Set([...(await codesOf(second)), ...gaps])
        seedCustomers(
            second,
            custCodes(1190).filter(code => !taken.has(code))
        )
        const made = Array.from({ length: 12 }, (_, at) =>
            customer({ book: second, display_name: `客 ${'あ'.repeat(at + 1)}` })
        )
        await inBatches(CUSTOMERS, made, 12)
        const codes: unknown[] = []
        for (const { id } of made) codes.push(await codeOf(CUSTOMERS, id))
        expect(codes).toEqual([
            ...gaps,
            ...Array.from({ length: 10 }, (_, at) => `CUST-${at + 1191}`),
        ])
        const all = await codesOf(second)
        expect(new Set(all).size).toBe(all.length)
        expect(all.filter(code => code.startsWith('CUST'))).toHaveLength(1200)
    })
})

describe('a vendor', () => {
    const tax = (set: Row) => addVendor({ track_1099: true, ...set })
    const digits = invalid('A tax ID has 9 digits.', 'tax_id')

    test('has its legal name trimmed', async () => {
        const id = await addVendor({ legal_name: '  Jamal A. Okafor  ' })
        expect((await stored(VENDORS, id))?.legal_name).toBe('Jamal A. Okafor')
    })

    test.each([
        ['ein', '123456789', '12-3456789'],
        ['ein', '12 345 6789', '12-3456789'],
        ['ssn', '123 - 45 - 6789', '123-45-6789'],
    ])('stores a %s typed as %j with its dashes', async (tax_id_type, tax_id, dashed) => {
        const id = await tax({ tax_id_type, tax_id })
        expect((await stored(VENDORS, id))?.tax_id).toBe(dashed)
    })

    test('writes the dashes again when the type changes', async () => {
        const id = await tax({ tax_id_type: 'ein', tax_id: '12-3456789' })
        await changeVendor(id, { tax_id_type: 'ssn' })
        expect((await stored(VENDORS, id))?.tax_id).toBe('123-45-6789')
    })

    test.each([
        '12345678',
        '1234567890',
        '12-34A6789',
        '123.456.789',
    ])('takes no tax ID %j', async tax_id => {
        await expect(tax({ tax_id_type: 'ein', tax_id })).rejects.toMatchObject(digits)
        const id = await tax({ tax_id_type: 'ein', tax_id: '12-3456789' })
        await expect(changeVendor(id, { tax_id })).rejects.toMatchObject(digits)
        expect((await stored(VENDORS, id))?.tax_id).toBe('12-3456789')
    })

    test('takes no tax ID type', async () => {
        const id = await addVendor({ tax_id_type: null })
        expect((await stored(VENDORS, id))?.tax_id_type).toBeNull()
    })

    test.each([null, 'net_30'])('takes the terms %j', async terms => {
        const id = await addVendor({ terms })
        expect((await stored(VENDORS, id))?.terms).toBe(terms)
    })

    test('takes no terms that are not in the list', async () => {
        await expect(addVendor({ terms: 'net_90' })).rejects.toMatchObject({ code: 'invalid_row' })
    })

    test('needs a type for a tax ID, and none for no tax ID', async () => {
        await expect(tax({ tax_id: '123456789' })).rejects.toMatchObject(
            invalid('Choose whether the tax ID is an EIN or an SSN.', 'tax_id_type')
        )
        const id = await tax({ tax_id: '   ' })
        expect((await stored(VENDORS, id))?.tax_id).toBeNull()
        await tax({ tax_id_type: 'ein' })
    })

    test('shows its tax ID whole to a reader of the book', async () => {
        const id = await tax({ tax_id_type: 'ssn', tax_id: '987-65-4321' })
        const found = (await rows(await person('reader'), VENDORS)).find(row => row.id === id)
        expect(found?.tax_id).toBe('987-65-4321')
    })

    test('names an active expense account of the book', async () => {
        const field = 'expense_account'
        const rent = await accountOf('expense', 'rent_lease')
        const closed = await accountOf('expense', 'utilities', main, { inactive: true })
        const elsewhere = await accountOf('expense', 'utilities', second)
        const ledger =
            "A vendor's default expense account cannot be Accounts receivable or Accounts payable."
        await expect(addVendor({ expense_account: newId() })).rejects.toMatchObject(
            invalid('The expense account does not exist.', field)
        )
        await expect(addVendor({ expense_account: closed })).rejects.toMatchObject(
            invalid('The expense account is inactive.', field)
        )
        for (const type of ['accounts_receivable', 'accounts_payable']) {
            const account = await accountOf(type, type)
            await expect(addVendor({ expense_account: account })).rejects.toMatchObject(
                invalid(ledger, field)
            )
        }
        await expect(addVendor({ expense_account: elsewhere })).rejects.toMatchObject(
            otherBook(field)
        )
        const id = await addVendor({ expense_account: rent })
        // The check runs when the field changes
        await server.records.update('books/accounts', rent, { inactive: true })
        await changeVendor(id, { notes: 'Paid by check.' })
        await expect(changeVendor(id, { expense_account: closed })).rejects.toMatchObject(
            invalid('The expense account is inactive.', field)
        )
    })

    test('loses a deleted account, and the log of the account has the count', async () => {
        const account = await accountOf('expense', 'rent_lease')
        const [one, two] = [
            await addVendor({ expense_account: account }),
            await addVendor({ expense_account: account }),
        ]
        await drop('books/accounts', account)
        expect((await stored(VENDORS, one))?.expense_account).toBeNull()
        expect((await stored(VENDORS, two))?.expense_account).toBeNull()
        const entry = (await logOf(account)).find(row => row.verb === 'deleted')
        expect(entry?.metadata).toEqual({ book: main, cleared_vendors: 2 })
    })

    test('is deleted, and the products that prefer it lose it', async () => {
        const id = await tax({ tax_id_type: 'ein', tax_id: '18-5092741' })
        const product = await server.records.create(
            'books/products',
            await serviceRow(server.records, main, { preferred_vendor: id })
        )
        await drop(VENDORS, id)
        expect(await stored(VENDORS, id)).toBeNull()
        expect((await stored('books/products', product.id))?.preferred_vendor).toBeNull()
        const entry = (await logOf(id)).find(row => row.verb === 'deleted')
        expect(entry?.metadata).toEqual({ book: main, cleared_products: 1 })
    })
})

const LINKS_KEPT = {
    code: 'rejected',
    reason: 'cleared_links',
    message: 'A record with links cannot be deleted and made again in one save.',
}

describe('a delete and an insert of one id in one write', () => {
    const preferring = async (id: string) =>
        server.records.create(
            'books/products',
            await serviceRow(server.records, main, { preferred_vendor: id })
        )

    const again = async (address: string, id: string, row: Row) =>
        (await owner()).connection.write([
            { op: 'delete', collection: address, id },
            { op: 'insert', collection: address, row: { ...row, id } },
        ])

    test('of an account does not clear the accounts of vendors', async () => {
        const account = await accountOf('expense', 'rent_lease')
        const id = await addVendor({ expense_account: account })
        // The fields that a client may write
        const row = { book: main, name: word(), type: 'expense', detail_type: 'rent_lease' }
        await expect(again('books/accounts', account, row)).rejects.toMatchObject(LINKS_KEPT)
        expect((await stored(VENDORS, id))?.expense_account).toBe(account)
    })

    test('of a vendor does not clear the products that prefer it', async () => {
        const id = await addVendor()
        const product = await preferring(id)
        await expect(again(VENDORS, id, vendor())).rejects.toMatchObject(LINKS_KEPT)
        expect((await stored('books/products', product.id))?.preferred_vendor).toBe(id)
    })

    test('is permitted for a vendor that nothing names', async () => {
        const id = await addVendor()
        await again(VENDORS, id, vendor())
        expect(await stored(VENDORS, id)).not.toBeNull()
    })

    // What a write notes for the log goes with the write
    test('leaves no count when the write is refused', async () => {
        const account = await accountOf('expense', 'rent_lease')
        await addVendor({ expense_account: account })
        const { connection } = await owner()
        await expect(
            connection.write([
                { op: 'delete', collection: 'books/accounts', id: account },
                { op: 'insert', collection: CUSTOMERS, row: customer({ display_name: ' ' }) },
            ])
        ).rejects.toMatchObject({ code: 'rejected' })
        await addCustomer({ id: account })
        await drop(CUSTOMERS, account)
        const entry = (await logOf(account)).find(row => row.verb === 'deleted')
        expect(entry?.metadata).toEqual({ book: main })
    })

    test('leaves no count after a delete of server code', async () => {
        const id = await addVendor()
        await preferring(id)
        await server.records.delete(VENDORS, id)
        await add(VENDORS, vendor({ id }))
        await changeVendor(id, { notes: 'Back.' })
        await drop(VENDORS, id)
        const entry = (await logOf(id)).find(row => row.verb === 'deleted')
        expect(entry?.metadata).toEqual({ book: main })
    })
})

describe('a contact', () => {
    const ONE_PARTY = 'A contact belongs to exactly one customer or vendor.'
    const GONE = 'That customer or vendor no longer exists.'

    test('belongs to exactly one customer or vendor of its book', async () => {
        const [party, other] = [await addCustomer(), await addVendor()]
        const elsewhere = await addCustomer({ book: second })
        const one = { code: 'rejected', message: ONE_PARTY }
        await expect(addContact({ customer: party, vendor: other })).rejects.toMatchObject(one)
        await expect(addContact({})).rejects.toMatchObject(one)
        await expect(addContact({ customer: newId() })).rejects.toMatchObject({ message: GONE })
        await expect(addContact({ vendor: newId() })).rejects.toMatchObject({ message: GONE })
        await expect(addContact({ customer: elsewhere })).rejects.toMatchObject(
            otherBook('customer')
        )
        await addContact({ vendor: other })
    })

    test('keeps its party', async () => {
        const [party, other, maker] = [await addCustomer(), await addCustomer(), await addVendor()]
        const id = await addContact({ customer: party })
        await expect(change(CONTACTS, id, { customer: other })).rejects.toMatchObject(
            fixed('customer')
        )
        await expect(change(CONTACTS, id, { customer: null, vendor: maker })).rejects.toMatchObject(
            { code: 'rejected', reason: 'field_fixed' }
        )
        await change(CONTACTS, id, { role: 'Buyer' })
    })

    test('has a name', async () => {
        const party = await addCustomer()
        for (const name of ['  ', '\u200B']) {
            await expect(addContact({ customer: party, name })).rejects.toMatchObject(
                invalid('Enter a name.', 'name')
            )
        }
    })

    test('is the one primary contact of its party', async () => {
        const [party, other] = [await addCustomer(), await addCustomer()]
        const primary = async (id: string) => {
            const row = await stored(CONTACTS, id)
            return [row?.is_primary, row?.primary_key]
        }
        const first = await addContact({ customer: party, is_primary: true })
        const theirs = await addContact({ customer: other, is_primary: true })
        const next = await addContact({ customer: party, is_primary: true })
        expect(await primary(first)).toEqual([false, null])
        expect(await primary(next)).toEqual([true, `customer:${party}`])
        expect(await primary(theirs)).toEqual([true, `customer:${other}`])
        await change(CONTACTS, first, { is_primary: true })
        expect(await primary(first)).toEqual([true, `customer:${party}`])
        expect(await primary(next)).toEqual([false, null])
        // Two records changed, so each has an entry
        expect((await logOf(next)).map(row => row.verb)).toContain('updated')
    })

    // A customer and a vendor are two collections, so one id can be in both, also in two books
    test('stays when a vendor with the id of its customer gets one in another book', async () => {
        const party = await addCustomer({ book: second })
        const contact = await addContact({ book: second, customer: party, is_primary: true })
        const before = await stored(CONTACTS, contact)
        const entries = (await logOf(contact)).length
        const keeper = await person('keeper')
        // The control: the keeper has no right in the other book
        await expect(
            insert(keeper, CONTACTS, { id: newId(), book: second, name: 'Bo', customer: party })
        ).rejects.toMatchObject({ code: 'rule_denied' })
        await insert(keeper, VENDORS, vendor({ id: party }))
        await insert(keeper, CONTACTS, {
            id: newId(),
            book: main,
            name: 'Bo',
            vendor: party,
            is_primary: true,
        })
        expect(await stored(CONTACTS, contact)).toMatchObject({
            is_primary: true,
            _version: before?._version,
        })
        expect(await logOf(contact)).toHaveLength(entries)
    })

    test('is one for a customer and one for a vendor with the same id', async () => {
        const party = await addCustomer()
        await addVendor({ id: party })
        const theirs = await addContact({ customer: party, is_primary: true })
        const ours = await addContact({ vendor: party, is_primary: true })
        expect((await stored(CONTACTS, theirs))?.is_primary).toBe(true)
        expect((await stored(CONTACTS, ours))?.is_primary).toBe(true)
        const next = await addContact({ vendor: party, is_primary: true })
        expect((await stored(CONTACTS, ours))?.is_primary).toBe(false)
        expect((await stored(CONTACTS, next))?.is_primary).toBe(true)
        expect((await stored(CONTACTS, theirs))?.is_primary).toBe(true)
    })

    test('goes with its party', async () => {
        const party = await addCustomer()
        const id = await addContact({ customer: party, is_primary: true })
        await drop(CUSTOMERS, party)
        expect(await stored(CONTACTS, id)).toBeNull()
        const entry = (await logOf(id)).find(row => row.verb === 'deleted')
        expect(entry?.metadata).toEqual({ book: main })
    })
})

describe('a record keeps its book', () => {
    // A delete and a new insert of one id in one write run no update hook
    test.each([
        [CUSTOMERS, customer],
        [VENDORS, vendor],
    ] as const)('%s, also by a delete and an insert in one write', async (address, row) => {
        const first = row()
        await add(address, first)
        const { connection } = await owner()
        const again = { ...first, book: second, display_name: word() }
        await expect(
            connection.write([
                { op: 'delete', collection: address, id: first.id },
                { op: 'insert', collection: address, row: again },
            ])
        ).rejects.toMatchObject(fixed('book'))
        await expect(change(address, first.id, { book: second })).rejects.toMatchObject(
            fixed('book')
        )
    })

    test('a contact keeps its party, also by a delete and an insert in one write', async () => {
        const [party, other] = [await addCustomer(), await addCustomer()]
        const id = await addContact({ customer: party })
        const { connection } = await owner()
        await expect(
            connection.write([
                { op: 'delete', collection: CONTACTS, id },
                {
                    op: 'insert',
                    collection: CONTACTS,
                    row: { id, book: main, name: 'Ada', customer: other },
                },
            ])
        ).rejects.toMatchObject(fixed('customer'))
    })
})

describe('the log', () => {
    test('has the book of each event, and no key and no tax ID', async () => {
        const secret = '246813579'
        const dashed = ['24-6813579', '246-81-3579']
        const id = await addVendor({ tax_id_type: 'ein', tax_id: secret, track_1099: true })
        await changeVendor(id, { tax_id_type: 'ssn' })
        await changeVendor(id, { tax_id: '975318642' })
        await changeVendor(id, { display_name: word(), tax_id: secret })
        await drop(VENDORS, id)
        const entries = await logOf(id)
        expect(entries.map(row => row.verb).sort()).toEqual([
            'created',
            'deleted',
            'updated',
            'updated',
            'updated',
        ])
        expect(entries.map(row => (row.metadata as Row | null)?.book)).toEqual(
            entries.map(() => main)
        )
        const all = JSON.stringify(await logs())
        for (const text of [secret, ...dashed, '975318642', '97-5318642']) {
            expect(all, text).not.toContain(text)
        }
        const snapshot = entries.find(row => row.verb === 'deleted')?.snapshot as Row
        expect(snapshot).toMatchObject({
            book: main,
            tax_id: '[redacted]',
            name_key: '[redacted]',
            sort_key: '[redacted]',
        })
        const updated = entries.find(row => (row.changes as Row | null)?.display_name)
        expect(updated?.changes).toMatchObject({
            name_key: { redacted: true },
            sort_key: { redacted: true },
        })
    })

    test('has a deleted customer with its book and its name', async () => {
        const name = word()
        const id = await addCustomer({ display_name: name })
        await drop(CUSTOMERS, id)
        const entry = (await logOf(id)).find(row => row.verb === 'deleted')
        expect(entry).toMatchObject({
            resource_type: CUSTOMERS,
            resource_label: name,
            metadata: { book: main },
        })
    })

    test('names no tax ID in a refusal', async () => {
        const taken = word()
        await addVendor({ display_name: taken })
        const refusals: Row[] = [
            { tax_id_type: 'ein', tax_id: '135792468-1' },
            { tax_id: '135792468' },
            { tax_id_type: 'ein', tax_id: '135792468', display_name: taken },
        ]
        for (const set of refusals) {
            const error = await addVendor(set).then(
                () => null,
                (refusal: Error) => refusal
            )
            expect(error, JSON.stringify(set)).not.toBeNull()
            // Each part of the refusal, not only the message
            const parts = JSON.stringify({ ...error, message: error?.message })
            expect(parts).not.toContain('135792468')
            expect(parts).not.toContain('13-5792468')
        }
    })
})

describe('the form and the fields', () => {
    test('a new party gets the default form of its host', async () => {
        for (const [address, id, host] of [
            [CUSTOMERS, await addCustomer(), customerHost],
            [VENDORS, await addVendor(), vendorHost],
        ] as const) {
            const form = String((await stored(address, id))?.form)
            expect((await server.records.get('core/forms', form))?.host).toBe(host.key)
        }
    })

    // A custom key of a form must never be that of a column
    test.each([
        ['customers', customerHost],
        ['vendors', vendorHost],
    ] as const)('the host of %s names each column', (name, host) => {
        const fields = Object.keys(schema.compiled.collections[name]?.fields ?? {})
        expect([...host.columns].sort()).toEqual([...new Set(['id', ...fields])].sort())
        for (const { key } of host.builtin) expect(fields).toContain(key)
    })

    test.each([
        [CUSTOMERS, customer],
        [VENDORS, vendor],
    ] as const)('%s takes no custom values of more than 60 KiB', async (address, row) => {
        const fields = { a: 'x'.repeat(61 * 1024) }
        await expect(server.records.create(address, row({ fields }))).rejects.toThrow(
            'The custom fields are too large.'
        )
    })
})

/** The ids that a search of the owner finds. */
async function found(address: string, text: string): Promise<string[]> {
    const { connection } = await owner()
    const query: SubscriptionQuery = {
        where: null,
        search: { text, prefix: true },
        orderBy: [{ field: 'id', direction: 'asc', nulls: 'last' }],
        limit: 50,
    }
    return new Promise((resolve, reject) => {
        const end = connection.subscribe(address, query, {
            onSnapshot(all) {
                resolve(all.map(row => String(row.id)))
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

// The search of a list is in the client, over the search index of the schema
describe.each([
    ['customer', CUSTOMERS, customer],
    ['vendor', VENDORS, vendor],
] as const)('the search of a %s', (_, address, row) => {
    test('finds it by its code, names, email and phone, and by no other field', async () => {
        const id = await add(
            address,
            row({
                display_name: 'Zéphyr Studio',
                code: 'QX-7',
                company: 'Quillworks Ltd',
                email: 'mira@kestrel.example',
                phone: '555-0199',
                notes: 'Prefers orchid invoices',
            })
        )
        for (const term of ['zephyr', 'ZÉPH', 'quillwork', 'kestrel', 'QX-7', '0199']) {
            expect(await found(address, term), term).toEqual([id])
        }
        expect(await found(address, 'orchid')).toEqual([])
        await change(address, id, { display_name: 'Basalt Goods' })
        expect(await found(address, 'zephyr')).toEqual([])
        expect(await found(address, 'basalt')).toEqual([id])
        await drop(address, id)
        expect(await found(address, 'basalt')).toEqual([])
    })
})

test('the search of a vendor finds its legal name, and no account number and no tax ID', async () => {
    const id = await addVendor({
        legal_name: 'Tamarind Holdings',
        account_number: 'ACCT-88412',
        tax_id_type: 'ein',
        tax_id: '864208642',
    })
    expect(await found(VENDORS, 'tamarind')).toEqual([id])
    for (const term of ['88412', '864208642', '86-4208642', '4208642']) {
        expect(await found(VENDORS, term), term).toEqual([])
    }
})
