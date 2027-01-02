// The copy of taxes and products into a new book, with set statements

import { newId, type Row, type SubscriptionQuery } from '@ferrobase/client'
import { insert, rows, update } from '@tinycld/core/server-test-helpers'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { type Ledger, startLedger } from '../tests/ledger-world'
import {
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

const ACCOUNTS = 'books/accounts'
const AGENCIES = 'books/tax_agencies'
const RATES = 'books/tax_rates'
const COMPONENTS = 'books/tax_rate_components'
const PRODUCTS = 'books/products'
const ITEMS = 'books/bundle_items'
const SETTINGS = 'books/settings'

let ledger: Ledger
let source = ''
const ids = { service: '', bundle: '', vendor: '', group: '', retired: '', old: '' }

const ofBook = async (address: string, book: string) =>
    (await rows(ledger.owner, address)).filter(row => row.book === book)
const named = (found: Row[], name: unknown, key = 'name') => found.find(row => row[key] === name)
const add = (address: string, row: Row) => ledger.server.records.create(address, row)
const stored = async (address: string, id: string) =>
    (await ledger.server.records.get(address, id)) as Row

async function copyOf(from: string, copyKinds: string[]) {
    const id = newId()
    const slug = `c-${id.slice(-12).toLowerCase()}`
    const args = { id, name: 'Copy', slug, defaultLevel: 'none', copyFrom: from, copyKinds }
    await ledger.owner.connection.call('books.createBook', args)
    return id
}

function searched(book: string, text: string): Promise<unknown[]> {
    const query: SubscriptionQuery = {
        where: null,
        search: { text },
        orderBy: [{ field: 'id', direction: 'asc', nulls: 'last' }],
        limit: 50,
    }
    return new Promise((resolve, reject) => {
        const end = ledger.owner.connection.subscribe(PRODUCTS, query, {
            onSnapshot(found) {
                resolve(found.filter(row => row.book === book).map(row => row.id))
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

/** A custom field on the form of the products, which the first product of a person made. */
async function addCustomField() {
    const [form] = await rows(ledger.owner, 'core/forms')
    const definition = form?.definition as { fields: object[] }
    const field = {
        key: 'shelf',
        kind: 'textarea',
        label: 'Shelf',
        page: 'main',
        width: 'full',
        required: false,
        hidden: false,
    }
    await ledger.server.records.update('core/forms', String(form?.id), {
        definition: { ...definition, fields: [...definition.fields, field] },
    })
}

beforeAll(async () => {
    ledger = await startLedger()
    const { records } = ledger.server
    source = ledger.books.main
    const {
        name_key: _,
        code: __,
        ...service
    } = (await serviceRow(records, source, {
        name: 'Gadgetry work',
        price: 1250,
        taxable: true,
    })) as Row & { id: string }
    const { currency: ___, ...client } = service
    await insert(ledger.owner, PRODUCTS, client as Row & { id: string })
    ids.service = String(client.id)
    await addCustomField()
    await update(ledger.owner, PRODUCTS, ids.service, { fields: { shelf: 'B4' } })

    const vendor = await add('books/vendors', vendorRow(source))
    ids.vendor = vendor.id
    await records.update(PRODUCTS, ids.service, { preferred_vendor: vendor.id })
    const parts = await add(
        PRODUCTS,
        await serviceRow(records, source, { name: 'Old part', inactive: true })
    )
    ids.old = parts.id
    const bundle = await add(PRODUCTS, productRow(source, { type: 'bundle', name: 'Starter kit' }))
    ids.bundle = bundle.id
    await add(ITEMS, { ...bundleItemRow(source, bundle.id, ids.service), quantity: 2.5 })
    const customer = await add('books/customers', customerRow(source))
    await add('books/party_contacts', contactRow(source, { customer: customer.id }))

    const rate = async (name: string, set: Row = {}) =>
        (await add(RATES, await ownRateRow(records, source, { name, ...set }))).id
    const a = await rate('State rate')
    const b = await rate('City rate')
    ids.retired = await rate('Retired rate', { inactive: true })
    ids.group = (await writeGroup(ledger.server, source, [a, b], { name: 'Combined' })).group.id
    await records.update(RATES, ids.group, { is_default: true })
    const [agency] = await ofBook(AGENCIES, source)
    await records.update(AGENCIES, String(agency?.id), { name: 'First agency' })
    // An inactive agency with no rate
    const account = await liabilityAccount(records, source)
    await add(AGENCIES, { id: newId(), book: source, account, name: 'Closed', inactive: true })
})

afterAll(async () => {
    await ledger?.stop()
})

describe('a copy of all three kinds', () => {
    let copy = ''

    beforeAll(async () => {
        copy = await copyOf(source, ['accounts', 'products', 'tax_rates'])
    })

    const accountName = async (id: unknown) => (await stored(ACCOUNTS, String(id))).name

    test('brings the agencies, each with the copied account', async () => {
        const [from, to] = [await ofBook(AGENCIES, source), await ofBook(AGENCIES, copy)]
        expect(to).toHaveLength(from.length)
        for (const agency of from) {
            const copied = named(to, agency.name) as Row
            expect(copied.id).not.toBe(agency.id)
            expect(copied.inactive).toBe(agency.inactive)
            expect((await stored(ACCOUNTS, String(copied.account))).book).toBe(copy)
            expect(await accountName(copied.account)).toBe(await accountName(agency.account))
        }
    })

    test('brings the rates, and a group names the copied rates', async () => {
        const rates = await ofBook(RATES, copy)
        const agencies = (await ofBook(AGENCIES, copy)).map(row => row.id)
        expect(rates.map(row => row.name).sort()).toEqual(
            ['City rate', 'Combined', 'Retired rate', 'State rate'].sort()
        )
        for (const rate of rates.filter(row => row.type === 'rate')) {
            expect(agencies).toContain(rate.agency)
            expect(rate.rate_ppm).toBe(10_000)
        }
        expect(named(rates, 'Retired rate')?.inactive).toBe(true)
        const group = named(rates, 'Combined') as Row
        expect(group).toMatchObject({ is_default: true, default_key: copy })
        const components = await ofBook(COMPONENTS, copy)
        expect(components.map(row => [row.parent, row.rate, row.position]).sort()).toEqual(
            [
                [group.id, named(rates, 'State rate')?.id, 1],
                [group.id, named(rates, 'City rate')?.id, 2],
            ].sort()
        )
        // The source keeps its default
        expect((await stored(RATES, ids.group)).default_key).toBe(source)
    })

    test('brings the products with their form and fields, and no vendor or stock', async () => {
        const products = await ofBook(PRODUCTS, copy)
        expect(products).toHaveLength((await ofBook(PRODUCTS, source)).length)
        const from = await stored(PRODUCTS, ids.service)
        const to = named(products, 'Gadgetry work') as Row
        expect(to.form).toBeTruthy()
        expect(to).toMatchObject({
            code: from.code,
            price: 1250,
            taxable: true,
            form: from.form,
            fields: { shelf: 'B4' },
            currency: 'USD',
            preferred_vendor: null,
            items_note: null,
            asset_account: null,
            reorder_point: null,
            quantity_on_hand: null,
            stock_value: null,
            low_stock: false,
        })
        expect(await accountName(to.income_account)).toBe(await accountName(from.income_account))
        expect((await stored(ACCOUNTS, String(to.income_account))).book).toBe(copy)
        const sortKey = String((await stored(PRODUCTS, String(to.id))).sort_key)
        expect(sortKey).toBe(String(from.sort_key).replace(ids.service, String(to.id)))
        expect(named(products, 'Old part')?.inactive).toBe(true)
        const bundle = named(products, 'Starter kit') as Row
        expect(await ofBook(ITEMS, copy)).toMatchObject([
            { bundle: bundle.id, product: to.id, quantity: 2.5 },
        ])
    })

    test('brings no customer, vendor or contact', async () => {
        for (const address of ['books/customers', 'books/vendors', 'books/party_contacts']) {
            expect(await ofBook(address, source), address).not.toEqual([])
            expect(await ofBook(address, copy), address).toEqual([])
        }
    })

    test('a search in the new book finds a copied product', async () => {
        const to = named(await ofBook(PRODUCTS, copy), 'Gadgetry work') as Row
        expect(await searched(copy, 'Gadgetry')).toEqual([to.id])
    })

    // Only owners and admins read the log of core, and `books.recordHistory` never gives the source
    test('names its source only in the metadata of one entry', async () => {
        const entries = (await rows(ledger.owner, 'core/audit_logs')).filter(
            entry => entry.resource_id === copy || (entry.metadata as Row | null)?.book === copy
        )
        const withSource = entries.filter(entry => JSON.stringify(entry).includes(source))
        expect(withSource.map(entry => entry.verb)).toEqual(['books.rows_copied'])
        const { from, ...rest } = withSource[0]?.metadata as Row
        expect(from).toBe(source)
        expect(rest).toEqual({
            book: copy,
            accounts: (await ofBook(ACCOUNTS, source)).length,
            products: (await ofBook(PRODUCTS, source)).length,
            tax_rates: 4,
        })
        expect(JSON.stringify({ ...withSource[0], metadata: rest })).not.toContain(source)
    })

    test('is not empty, so it is not deleted', async () => {
        await expect(
            ledger.owner.connection.call('books.deleteBook', { id: copy })
        ).rejects.toMatchObject({ code: 'rejected', reason: 'book_not_empty' })
    })

    test('a new default in the copy clears the copied one', async () => {
        const rates = await ofBook(RATES, copy)
        const rate = String(named(rates, 'State rate')?.id)
        await update(ledger.owner, RATES, rate, { is_default: true })
        const defaults = (await ofBook(RATES, copy)).filter(row => row.is_default)
        expect(defaults.map(row => row.id)).toEqual([rate])
    })
})

describe('a copy of one kind', () => {
    const count = async (book: string) => ({
        accounts: (await ofBook(ACCOUNTS, book)).length,
        agencies: (await ofBook(AGENCIES, book)).length,
        products: (await ofBook(PRODUCTS, book)).length,
    })

    test('of only the products brings the chart', async () => {
        const from = await count(source)
        const copy = await copyOf(source, ['products'])
        expect(await count(copy)).toEqual({ ...from, agencies: 0 })
    })

    test('of only the taxes brings the chart', async () => {
        const from = await count(source)
        const copy = await copyOf(source, ['tax_rates'])
        expect(await count(copy)).toEqual({ ...from, products: 0 })
    })

    test('takes the currency of the new book', async () => {
        const [settings] = await ofBook(SETTINGS, ledger.books.third)
        await ledger.server.records.update(SETTINGS, String(settings?.id), { currency: 'CAD' })
        const { records } = ledger.server
        await add(PRODUCTS, await serviceRow(records, ledger.books.third, { currency: 'CAD' }))
        const copy = await copyOf(ledger.books.third, ['products'])
        expect((await ofBook(PRODUCTS, copy)).map(row => row.currency)).toEqual(['CAD'])
    })
})

// Only a fault of the database can break a link of the source, so the tests write one past each check
test('a product with an account of another book is copied with no account, and the log says how many', async () => {
    const other = await ledger.account('income', {}, ledger.books.second)
    const [row] = ledger.raw<{ account: string }>(
        'SELECT income_account AS account FROM books_products WHERE id = ?',
        ids.service
    )
    ledger.raw('UPDATE books_products SET income_account = ? WHERE id = ?', other, ids.service)
    try {
        const copy = await copyOf(source, ['products'])
        const copied = named(await ofBook(PRODUCTS, copy), 'Gadgetry work') as Row
        expect(copied.income_account).toBeNull()
        const entry = (await rows(ledger.owner, 'core/audit_logs')).find(
            found => found.resource_id === copy && found.verb === 'books.rows_copied'
        )
        expect(entry?.metadata).toMatchObject({ products_without_account: 1 })
    } finally {
        ledger.raw(
            'UPDATE books_products SET income_account = ? WHERE id = ?',
            String(row?.account),
            ids.service
        )
    }
})

test('a copy that fails leaves nothing', async () => {
    const [agency] = await ofBook(AGENCIES, source)
    const other = await liabilityAccount(ledger.server.records, ledger.books.second)
    const id = String(agency?.id)
    const account = String(agency?.account)
    ledger.raw('UPDATE books_tax_agencies SET account = ? WHERE id = ?', other, id)
    try {
        const before = (await rows(ledger.owner, 'books/books')).length
        const accounts = (await rows(ledger.owner, ACCOUNTS)).length
        await expect(copyOf(source, ['tax_rates'])).rejects.toMatchObject({
            code: 'rejected',
            reason: 'book_copy_failed',
            message: 'The book was not copied: some data of the book to copy from is damaged.',
        })
        expect(await rows(ledger.owner, 'books/books')).toHaveLength(before)
        expect(await rows(ledger.owner, ACCOUNTS)).toHaveLength(accounts)
    } finally {
        ledger.raw('UPDATE books_tax_agencies SET account = ? WHERE id = ?', account, id)
    }
})
