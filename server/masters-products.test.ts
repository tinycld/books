// Products and bundles: the checks of each write, the keys and the codes that the server sets, the one entry of the
// log for a save, and what a product holds of the chart of accounts

import { connect, newId, type Row } from '@ferrobase/client'
import {
    type Client,
    insert,
    remove,
    rows,
    startCoreServer,
    type TestServer,
    update,
} from '@tinycld/core/server-test-helpers'
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest'
import { productHost } from '../shared/form-hosts'
import { OWNER, TEST_ENV } from './test-books'
import { accountRow, entryRow, lineRow } from './test-ledger'
import { agencyRow } from './test-masters'

const PRODUCTS = 'books/products'
const ITEMS = 'books/bundle_items'
const ACCOUNTS = 'books/accounts'
const VENDORS = 'books/vendors'

let server: TestServer
const clients = new Map<string, Client>()
let main = ''
let second = ''
// An income account and a cost of goods sold account of `main`
let sales = ''
let goods = ''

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

const refused = (reason: string, message: string, field?: string) => ({
    code: 'rejected',
    reason,
    message,
    ...(field && { field }),
})
const invalid = (message: string, field?: string) => refused('product_invalid', message, field)
const fixed = (field: string) => ({ code: 'rejected', reason: 'field_fixed', field })
const otherBook = (field: string) => ({ code: 'rejected', reason: 'book_link', field })

// A name of a test belongs to one test only
const word = () => `P${newId().slice(-14)}`

const service = (set: Row = {}) => ({
    id: newId(),
    book: main,
    type: 'service',
    name: word(),
    income_account: sales,
    ...set,
})
const bundle = (set: Row = {}) => ({
    id: newId(),
    book: main,
    type: 'bundle',
    name: word(),
    ...set,
})
const item = (of: string, product: string, set: Row = {}) => ({
    id: newId(),
    book: main,
    bundle: of,
    product,
    quantity: 1,
    position: 0,
    ...set,
})

const add = async (address: string, row: Row & { id: string }) => {
    await insert(await owner(), address, row)
    return row.id
}
const addService = (set: Row = {}) => add(PRODUCTS, service(set))
const addBundle = (set: Row = {}) => add(PRODUCTS, bundle(set))
const addItem = (of: string, product: string, set: Row = {}) => add(ITEMS, item(of, product, set))

const change = async (address: string, id: string, set: Row) =>
    update(await owner(), address, id, set)
const changeProduct = (id: string, set: Row) => change(PRODUCTS, id, set)
const changeItem = (id: string, set: Row) => change(ITEMS, id, set)
const drop = async (address: string, id: string) => remove(await owner(), address, id)
const stored = async (address: string, id: string) =>
    (await server.records.get(address, id)) as Row | null

type Write = Parameters<Client['connection']['write']>[0][number]
const JSON_FIELDS = { jsonFields: new Set(['fields']) }
const write = async (ops: Write[]) => (await owner()).connection.write(ops, JSON_FIELDS)
const inserted = (collection: string, row: Row & { id: string }): Write => ({
    op: 'insert',
    collection,
    row,
})

/** A new bundle and its items in one write, as a form saves it. */
async function saveBundle(head: Row & { id: string }, items: (Row & { id: string })[]) {
    await write([inserted(PRODUCTS, head), ...items.map(row => inserted(ITEMS, row))])
}

async function accountOf(type: string, detail: string, book = main, set: Row = {}) {
    const name = word()
    const keys = { name, name_key: `:${name}`, full_name: name }
    const row = accountRow(book, { ...keys, type, detail_type: detail, ...set })
    return (await server.records.create(ACCOUNTS, row)).id
}
const incomeAccount = (book = main, set: Row = {}) =>
    accountOf('income', 'service_income', book, set)
const expenseAccount = (book = main, set: Row = {}) => accountOf('expense', 'rent_lease', book, set)

const addVendor = async (book = main) => add(VENDORS, { id: newId(), book, display_name: word() })

const logs = async () => rows(await owner(), 'core/audit_logs')
const logOf = async (...resources: string[]) =>
    (await logs()).filter(row => resources.includes(String(row.resource_id)))
const metadataOf = (entry: Row | undefined) => entry?.metadata as Row
// Each test that asks for it has one change after the create
const changedEntry = (entries: Row[]) => entries.find(row => row.verb === 'updated')

beforeAll(async () => {
    server = await startCoreServer(TEST_ENV)
    for (const book of await rows(await owner(), 'books/books')) {
        if (book.slug === 'main') main = String(book.id)
        if (book.slug === 'second') second = String(book.id)
    }
    sales = await incomeAccount()
    goods = await accountOf('cost_of_goods_sold', 'supplies_materials')
})

afterAll(async () => {
    for (const { connection } of clients.values()) connection.close()
    await server?.stop()
})

const taken = (name: string) => `A product or service named “${name}” already exists.`

describe('the name of a product', () => {
    test('is stored trimmed, with the currency of the book and the keys of the server', async () => {
        const name = word()
        const id = await addService({ name: `  ${name}  ` })
        expect(await stored(PRODUCTS, id)).toMatchObject({
            name,
            name_key: name.toLowerCase(),
            sort_key: `${name.toLowerCase()}\u001f${id}`,
            currency: 'USD',
            items_note: null,
        })
        const blank = invalid('Enter a name.', 'name')
        await expect(addService({ name: '   ' })).rejects.toMatchObject(blank)
        await expect(changeProduct(id, { name: ' ' })).rejects.toMatchObject(blank)
    })

    test('is taken in another case and another composition, also by a bundle', async () => {
        const tag = word()
        await addService({ name: `\u00C4pfel ${tag}` })
        const other = `A\u0308PFEL ${tag}`
        const refusal = refused('product_name', taken(other), 'name')
        await expect(addService({ name: other })).rejects.toMatchObject(refusal)
        await expect(addBundle({ name: other })).rejects.toMatchObject(refusal)
        const id = await addService()
        await expect(changeProduct(id, { name: other })).rejects.toMatchObject(refusal)
    })

    test('can change its case, and is free in each book', async () => {
        const name = word()
        const id = await addService({ name })
        await changeProduct(id, { name: name.toUpperCase() })
        const account = await incomeAccount(second)
        await addService({ name, book: second, income_account: account })
    })
})

describe('the code of a product', () => {
    const codeOf = async (id: string) => (await stored(PRODUCTS, id))?.code

    test('comes from the name, or is ITEM', async () => {
        const first = await addService({ name: 'Wireless Access Point' })
        const next = await addService({ name: 'Wired Antenna Pole' })
        const plain = await addService({ name: '李明' })
        expect(await codeOf(first)).toBe('WAP')
        expect(await codeOf(next)).toBe('WAP-2')
        expect(await codeOf(plain)).toBe('ITEM')
    })

    test('that a person types is trimmed, in capitals, checked and free', async () => {
        const id = await addService({ code: '      zz-typed-1      ' })
        expect(await codeOf(id)).toBe('ZZ-TYPED-1')
        await expect(addService({ code: 'zz-typed-1' })).rejects.toMatchObject(
            refused('product_code', 'Another product or service has the code ZZ-TYPED-1.', 'code')
        )
        for (const code of ['A', 'SIXTEENLETTERSXX', 'new']) {
            await expect(addService({ code }), code).rejects.toMatchObject({
                reason: 'product_code',
                field: 'code',
            })
        }
        await changeProduct(id, { code: '' })
        expect(await codeOf(id)).not.toBe('ZZ-TYPED-1')
    })

    test('two bundles of a customer and a product can have one code', async () => {
        await add('books/customers', {
            id: newId(),
            book: main,
            display_name: word(),
            code: 'SAME-1',
        })
        await addService({ code: 'SAME-1' })
    })
})

describe('the type of a product', () => {
    const LATER = invalid('Inventory items come later.', 'type')

    test('is not inventory yet', async () => {
        await expect(addService({ type: 'inventory' })).rejects.toMatchObject(LATER)
        const id = await addService()
        await expect(changeProduct(id, { type: 'inventory' })).rejects.toMatchObject(LATER)
        await expect(
            server.records.create(PRODUCTS, service({ type: 'inventory' }))
        ).rejects.toThrow('Inventory items come later.')
    })

    test('turns from service to non-inventory and keeps each value', async () => {
        const rent = await expenseAccount()
        const values = {
            name: word(),
            vendor_part_no: 'SVC-WS',
            sales_description: 'Set up one workstation.',
            price: 15000,
            purchases: true,
            purchase_description: 'Imaging license.',
            cost: 2500,
            expense_account: rent,
        }
        const id = await addService(values)
        await changeProduct(id, { type: 'non_inventory' })
        expect(await stored(PRODUCTS, id)).toMatchObject({
            ...values,
            type: 'non_inventory',
            income_account: sales,
        })
    })

    test('of a bundle stays, and only a new product is a bundle', async () => {
        const kit = await addBundle()
        const plain = await addService()
        const stays = invalid('A bundle cannot change type.', 'type')
        const onlyNew = invalid('Only a new product can be a bundle.', 'type')
        await expect(
            changeProduct(kit, { type: 'service', income_account: sales })
        ).rejects.toMatchObject(stays)
        await expect(
            changeProduct(plain, { type: 'bundle', income_account: null })
        ).rejects.toMatchObject(onlyNew)
        // A delete and an insert of one id run no update hook
        const again = (id: string, row: Row & { id: string }) =>
            write([{ op: 'delete', collection: PRODUCTS, id }, inserted(PRODUCTS, row)])
        await expect(again(kit, service({ id: kit }))).rejects.toMatchObject(stays)
        await expect(again(plain, bundle({ id: plain }))).rejects.toMatchObject(onlyNew)
        const account = await incomeAccount(second)
        await expect(
            again(plain, service({ id: plain, book: second, income_account: account }))
        ).rejects.toMatchObject(fixed('book'))
        await expect(changeProduct(plain, { book: second })).rejects.toMatchObject(fixed('book'))
    })
})

describe('the income account of a product', () => {
    const field = 'income_account'

    test.each(['service', 'non_inventory'])('is required for a %s', async type => {
        await expect(addService({ type, income_account: null })).rejects.toMatchObject(
            invalid('Choose an income account.', field)
        )
        const id = await addService({ type })
        await expect(changeProduct(id, { income_account: '' })).rejects.toMatchObject(
            invalid('Choose an income account.', field)
        )
    })

    test('is an active income account of the book', async () => {
        const closed = await incomeAccount(main, { inactive: true })
        const rent = await expenseAccount()
        const elsewhere = await incomeAccount(second)
        await expect(addService({ income_account: newId() })).rejects.toMatchObject(
            invalid('The income account does not exist.', field)
        )
        await expect(addService({ income_account: closed })).rejects.toMatchObject(
            invalid('The income account is inactive.', field)
        )
        await expect(addService({ income_account: rent })).rejects.toMatchObject(
            invalid('The income account must be an Income or Other income account.', field)
        )
        await expect(addService({ income_account: elsewhere })).rejects.toMatchObject(
            otherBook(field)
        )
        await addService({ income_account: await accountOf('other_income', 'interest_earned') })
    })

    test('that became inactive stays at another change', async () => {
        const account = await incomeAccount()
        const id = await addService({ income_account: account })
        await server.records.update(ACCOUNTS, account, { inactive: true })
        await changeProduct(id, { vendor_part_no: 'SVC-PAY' })
        expect(await stored(PRODUCTS, id)).toMatchObject({
            vendor_part_no: 'SVC-PAY',
            income_account: account,
        })
    })
})

describe('the expense account of a product', () => {
    const field = 'expense_account'
    const LEDGER = "A product's expense account cannot be Accounts receivable or Accounts payable."
    const buying = (set: Row) => service({ purchases: true, ...set })

    test('is required while the product is purchased', async () => {
        await expect(add(PRODUCTS, buying({}))).rejects.toMatchObject(
            invalid('Choose an expense account.', field)
        )
        await add(PRODUCTS, buying({ expense_account: goods }))
    })

    test('is an active account of the book, not of receivables or payables', async () => {
        const closed = await expenseAccount(main, { inactive: true })
        await expect(add(PRODUCTS, buying({ expense_account: newId() }))).rejects.toMatchObject(
            invalid('The expense account does not exist.', field)
        )
        await expect(add(PRODUCTS, buying({ expense_account: closed }))).rejects.toMatchObject(
            invalid('The expense account is inactive.', field)
        )
        for (const type of ['accounts_receivable', 'accounts_payable']) {
            const account = await accountOf(type, type)
            await expect(add(PRODUCTS, buying({ expense_account: account }))).rejects.toMatchObject(
                invalid(LEDGER, field)
            )
        }
    })

    test('is kept and not checked while purchasing is off, and checked when it turns on', async () => {
        const closed = await expenseAccount(main, { inactive: true })
        const payable = await accountOf('accounts_payable', 'accounts_payable')
        const cases = [
            [closed, 'The expense account is inactive.'],
            [payable, LEDGER],
        ] as const
        for (const [account, message] of cases) {
            const id = await addService({ expense_account: account, cost: 3100 })
            expect(await stored(PRODUCTS, id)).toMatchObject({
                expense_account: account,
                cost: 3100,
            })
            await expect(changeProduct(id, { purchases: true })).rejects.toMatchObject(
                invalid(message, field)
            )
            expect((await stored(PRODUCTS, id))?.purchases).toBe(false)
        }
    })

    test('is of the book, also while purchasing is off', async () => {
        const elsewhere = await expenseAccount(second)
        await expect(addService({ expense_account: elsewhere })).rejects.toMatchObject(
            otherBook(field)
        )
        await expect(add(PRODUCTS, buying({ expense_account: elsewhere }))).rejects.toMatchObject(
            otherBook(field)
        )
    })
})

describe('the other fields of a product', () => {
    test('a vendor part number can repeat', async () => {
        await addService({ vendor_part_no: 'HW-CAT6' })
        await addService({ vendor_part_no: 'HW-CAT6' })
    })

    test('money is whole cents of zero or more', async () => {
        await expect(addService({ price: -1 })).rejects.toMatchObject({
            reason: 'field_limit',
            field: 'price',
        })
        await expect(addService({ cost: 1.5 })).rejects.toMatchObject({ code: 'invalid_row' })
    })

    test.each([
        ['asset_account', () => goods],
        ['reorder_point', () => 4],
        ['opening_quantity', () => 2],
        ['opening_value', () => 100],
        ['opening_date', () => '2030-05-10'],
    ])('%s belongs to an inventory item', async (field, value) => {
        const refusal = invalid(
            'Only an Inventory item has an inventory asset account, a reorder point and opening stock.',
            field
        )
        await expect(addService({ [field]: value() })).rejects.toMatchObject(refusal)
        const id = await addService()
        await expect(changeProduct(id, { [field]: value() })).rejects.toMatchObject(refusal)
    })

    // The form sends each of its fields, also the empty ones
    test('empty stock fields pass', async () => {
        const id = await addService({
            asset_account: '',
            preferred_vendor: '',
            opening_date: '',
            reorder_point: 0,
            opening_quantity: 0,
            opening_value: 0,
        })
        expect(await stored(PRODUCTS, id)).toMatchObject({
            asset_account: null,
            preferred_vendor: null,
        })
    })

    test('the preferred vendor is a vendor of the book, and goes with it', async () => {
        const field = 'preferred_vendor'
        const elsewhere = await addVendor(second)
        await expect(addService({ preferred_vendor: newId() })).rejects.toMatchObject(
            invalid('The preferred vendor does not exist.', field)
        )
        await expect(addService({ preferred_vendor: elsewhere })).rejects.toMatchObject(
            otherBook(field)
        )
        const vendor = await addVendor()
        const id = await addService({ preferred_vendor: vendor })
        await drop(VENDORS, vendor)
        expect((await stored(PRODUCTS, id))?.preferred_vendor).toBeNull()
        const entry = (await logOf(vendor)).find(row => row.verb === 'deleted')
        expect(entry?.metadata).toEqual({ book: main, cleared_products: 1 })
    })

    test('a new product gets the default form of its host', async () => {
        const id = await addService()
        const form = String((await stored(PRODUCTS, id))?.form)
        expect((await server.records.get('core/forms', form))?.host).toBe(productHost.key)
    })

    test('the custom values have at most 60 KiB', async () => {
        const fields = { a: 'x'.repeat(61 * 1024) }
        await expect(server.records.create(PRODUCTS, service({ fields }))).rejects.toThrow(
            'The custom fields are too large.'
        )
    })
})

describe('a bundle', () => {
    test.each([
        ['a price', () => ({ price: 100 })],
        ['a cost', () => ({ cost: 1 })],
        ['an income account', () => ({ income_account: sales })],
        ['an expense account', () => ({ expense_account: goods })],
        ['a purchase description', () => ({ purchase_description: 'Bought as a kit.' })],
        ['purchasing on', () => ({ purchases: true })],
    ])('has not %s of its own', async (_, own) => {
        await expect(addBundle(own())).rejects.toMatchObject(
            invalid('A bundle has no price, cost or accounts of its own.')
        )
    })

    test('is never taxable', async () => {
        const refusal = invalid(
            'A bundle has no tax setting of its own; each item in it has one.',
            'taxable'
        )
        await expect(addBundle({ taxable: true })).rejects.toMatchObject(refusal)
        const id = await addBundle()
        await expect(changeProduct(id, { taxable: true })).rejects.toMatchObject(refusal)
    })
})

describe('an item of a bundle', () => {
    test('is in a bundle and stays in it', async () => {
        const [plain, cable] = [await addService(), await addService()]
        const [home, office] = [await addBundle(), await addBundle()]
        await expect(addItem(plain, cable)).rejects.toMatchObject(
            invalid('Items belong to a bundle.', 'bundle')
        )
        await expect(addItem(newId(), cable)).rejects.toMatchObject(
            invalid('Items belong to a bundle.', 'bundle')
        )
        const id = await addItem(home, cable)
        const stays = invalid('An item stays in its bundle.', 'bundle')
        await expect(changeItem(id, { bundle: office })).rejects.toMatchObject(stays)
        await expect(
            write([
                { op: 'delete', collection: ITEMS, id },
                inserted(ITEMS, item(office, cable, { id })),
            ])
        ).rejects.toMatchObject(stays)
    })

    test('names an active product of the book, which is no bundle', async () => {
        const [home, office] = [await addBundle(), await addBundle()]
        const name = word()
        const ties = await addService({ name, inactive: true })
        const off = invalid(`“${name}” is inactive.`, 'product')
        await expect(addItem(home, office)).rejects.toMatchObject(
            invalid('A bundle cannot contain another bundle.', 'product')
        )
        await expect(addItem(home, newId())).rejects.toMatchObject(
            invalid('The product or service does not exist.', 'product')
        )
        await expect(addItem(home, ties)).rejects.toMatchObject(off)
        const id = await addItem(home, await addService())
        await expect(changeItem(id, { product: ties })).rejects.toMatchObject(off)
    })

    test('keeps a product that became inactive', async () => {
        const [home, ties] = [await addBundle(), await addService()]
        const id = await addItem(home, ties)
        await changeProduct(ties, { inactive: true })
        await changeItem(id, { quantity: 3 })
        expect(await stored(ITEMS, id)).toMatchObject({ quantity: 3, product: ties })
    })

    test('links only rows of its book', async () => {
        const account = await incomeAccount(second)
        const there = await addService({ book: second, income_account: account })
        const theirs = await addBundle({ book: second })
        const [home, cable] = [await addBundle(), await addService()]
        await expect(addItem(home, there)).rejects.toMatchObject(otherBook('product'))
        await expect(addItem(theirs, cable)).rejects.toMatchObject(otherBook('bundle'))
        const id = await addItem(home, cable)
        await expect(changeItem(id, { product: there })).rejects.toMatchObject(otherBook('product'))
        await expect(changeItem(id, { book: second })).rejects.toMatchObject(fixed('book'))
    })

    const QUANTITY = invalid('Enter a quantity above 0 with at most 2 decimals.', 'quantity')

    // 0.1 + 0.2 is not the number that a person types as 0.3
    test.each([0, 0.005, 1.234, 0.1 + 0.2, 1_000_000.01, -1])('takes no quantity %s', async q => {
        const [home, cable] = [await addBundle(), await addService()]
        await expect(addItem(home, cable, { quantity: q })).rejects.toMatchObject({
            reason: 'field_limit',
            field: 'quantity',
            message: QUANTITY.message,
        })
    })

    test('takes each quantity with at most 2 decimals', async () => {
        const [home, cable] = [await addBundle(), await addService()]
        for (const quantity of [0.01, 0.1, 2.5, 131072.02, 150000.1, 999999.99, 1_000_000]) {
            const id = await addItem(home, cable, { quantity })
            expect((await stored(ITEMS, id))?.quantity).toBe(quantity)
        }
    })

    const LIMIT = refused('bundle_item_limit', 'A bundle holds at most 50 items.')

    test('is one of at most 50: 51 are refused and nothing is saved', async () => {
        const cable = await addService()
        const head = bundle()
        const many = (count: number) =>
            Array.from({ length: count }, (_, at) => item(head.id, cable, { position: at }))
        const over = many(51)
        await expect(saveBundle(head, over)).rejects.toMatchObject(LIMIT)
        expect(await stored(PRODUCTS, head.id)).toBeNull()
        expect(await stored(ITEMS, over[0]?.id ?? '')).toBeNull()
        expect(await logOf(head.id)).toEqual([])

        const full = many(50)
        await saveBundle(head, full)
        await expect(addItem(head.id, cable, { position: 50 })).rejects.toMatchObject(LIMIT)
        // One out and one in, in one write
        await write([
            { op: 'delete', collection: ITEMS, id: full[0]?.id ?? '' },
            inserted(ITEMS, item(head.id, cable, { position: 50 })),
        ])
        const left = (await rows(await owner(), ITEMS)).filter(row => row.bundle === head.id)
        expect(left).toHaveLength(50)
    })

    test('one product can be on two rows', async () => {
        const [home, cable] = [await addBundle(), await addService()]
        await addItem(home, cable)
        await addItem(home, cable, { position: 1 })
    })
})

describe('the delete of a product', () => {
    test('is refused while bundles hold it', async () => {
        const cable = await addService()
        const [home, office] = [await addBundle(), await addBundle()]
        await addItem(home, cable)
        await addItem(home, cable, { position: 1 })
        await expect(drop(PRODUCTS, cable)).rejects.toMatchObject(
            refused(
                'product_in_use',
                'This item is in 1 bundle. Take it out of it first, or make it inactive.'
            )
        )
        await addItem(office, cable)
        await expect(drop(PRODUCTS, cable)).rejects.toMatchObject(
            refused(
                'product_in_use',
                'This item is in 2 bundles. Take it out of them first, or make it inactive.'
            )
        )
    })

    test('of a bundle takes its rows, and then the product goes too', async () => {
        const [home, cable] = [await addBundle(), await addService()]
        const id = await addItem(home, cable)
        await drop(PRODUCTS, home)
        expect(await stored(ITEMS, id)).toBeNull()
        await drop(PRODUCTS, cable)
        expect(await stored(PRODUCTS, cable)).toBeNull()
    })
})

describe('the log of a product', () => {
    test('has one entry for a bundle and its items, with its book', async () => {
        const cable = await addService()
        const name = word()
        const head = bundle({ name })
        const [one, two] = [
            item(head.id, cable, { quantity: 2 }),
            item(head.id, cable, { quantity: 0.5, position: 1 }),
        ]
        await saveBundle(head, [one, two])
        const entries = await logOf(head.id, one.id, two.id)
        expect(entries).toHaveLength(1)
        expect(entries[0]).toMatchObject({
            resource_type: PRODUCTS,
            resource_id: head.id,
            resource_label: name,
            verb: 'created',
        })
        expect(metadataOf(entries[0])).toEqual({
            book: main,
            changes: {
                name: { old: null, new: name },
                type: { old: null, new: 'bundle' },
                code: { old: null, new: expect.any(String) },
                form: { old: null, new: expect.any(String) },
            },
            items: {
                rows: [
                    { op: 'create', product: cable, quantity: 2, position: 0 },
                    { op: 'create', product: cable, quantity: 0.5, position: 1 },
                ],
                others: 0,
            },
        })
        expect((await stored(PRODUCTS, head.id))?.items_note).toBeNull()
    })

    test('has one entry for a change of the items alone, and none for no change', async () => {
        const [cable, ties] = [await addService(), await addService()]
        const head = bundle()
        const [one, two] = [item(head.id, cable), item(head.id, ties, { position: 1 })]
        await saveBundle(head, [one, two])
        const count = async () => (await logOf(head.id)).length

        await write([
            { op: 'update', collection: ITEMS, id: one.id, set: { quantity: 3 } },
            { op: 'delete', collection: ITEMS, id: two.id },
        ])
        expect(await count()).toBe(2)
        const entry = changedEntry(await logOf(head.id))
        expect(metadataOf(entry)).toEqual({
            book: main,
            changes: {},
            items: {
                rows: [
                    {
                        op: 'update',
                        product: cable,
                        quantity: 3,
                        position: 0,
                        old: { product: cable, quantity: 1, position: 0 },
                    },
                    { op: 'delete', product: ties, quantity: 1, position: 1 },
                ],
                others: 0,
            },
        })
        await changeItem(one.id, { quantity: 3 })
        expect(await count()).toBe(2)
        expect((await stored(PRODUCTS, head.id))?.items_note).toBeNull()
    })

    test('says what changed in a product, and keeps the book of a deleted one', async () => {
        const id = await addService({ price: 100 })
        await changeProduct(id, { price: 0, inactive: true })
        expect(metadataOf(changedEntry(await logOf(id)))).toEqual({
            book: main,
            changes: {
                price: { old: 100, new: 0 },
                inactive: { old: false, new: true },
            },
            items: null,
        })
        await drop(PRODUCTS, id)
        const entry = (await logOf(id)).find(row => row.verb === 'deleted')
        expect(metadataOf(entry).book).toBe(main)
        // The entries of the product only: an account of a test has its keys in its entry
        expect(JSON.stringify(await logOf(id))).not.toContain('name_key')
    })

    // The delete takes the items with the bundle, by the database: the log must say so
    test('names the items that a delete and an insert of their bundle removed', async () => {
        const cable = await addService()
        const head = bundle()
        const row = item(head.id, cable)
        await saveBundle(head, [row])
        await write([{ op: 'delete', collection: PRODUCTS, id: head.id }, inserted(PRODUCTS, head)])
        expect(await stored(ITEMS, row.id)).toBeNull()
        expect(metadataOf(changedEntry(await logOf(head.id))).items).toMatchObject({
            rows: [{ op: 'delete', product: cable, quantity: 1, position: 0 }],
            others: 0,
        })
    })

    test('has no entry of a write of server code with no person', async () => {
        const head = bundle()
        await server.records.create(PRODUCTS, head)
        const cable = await server.records.create(PRODUCTS, service())
        await server.records.create(ITEMS, item(head.id, cable.id))
        expect(await logOf(head.id)).toEqual([])
        expect((await stored(PRODUCTS, head.id))?.items_note).toBeNull()
    })

    /** Text fields on the form of the products, which the first product of a person made. */
    const addCustomFields = async (keys: string[]) => {
        const [form] = await rows(await owner(), 'core/forms')
        const definition = form?.definition as { fields: object[] }
        const custom = keys.map(key => ({
            key,
            kind: 'textarea',
            label: key,
            page: 'main',
            width: 'full',
            required: false,
            hidden: false,
        }))
        await server.records.update('core/forms', String(form?.id), {
            definition: { ...definition, fields: [...definition.fields, ...custom] },
        })
    }

    // The worst case: each letter of a text is a control character, which is 6 bytes in JSON, each of 50 rows changes
    // with the longest numbers, and two long custom fields change
    test('is below 32 KiB for the largest save of a bundle', async () => {
        const cable = await addService()
        const long = (letter: string, length: number) =>
            letter.repeat(length - 14) + newId().slice(-14)
        const texts = (letter: string) => ({
            name: long(letter, 200),
            vendor_part_no: letter.repeat(100),
            sales_description: letter.repeat(4000),
            fields: { shelf: letter.repeat(400), aisle: letter.repeat(400) },
        })
        await addCustomFields(['shelf', 'aisle'])
        const head = bundle(texts('\u0001'))
        const largest = Number.MAX_SAFE_INTEGER
        const rows50 = Array.from({ length: 50 }, (_, at) =>
            item(head.id, cable, { quantity: 999999.99, position: largest - at })
        )
        await saveBundle(head, rows50)
        await write([
            { op: 'update', collection: PRODUCTS, id: head.id, set: texts('\u0002') },
            ...rows50.map(
                ({ id }, at): Write => ({
                    op: 'update',
                    collection: ITEMS,
                    id,
                    set: { quantity: 999999.98, position: largest - 50 - at },
                })
            ),
        ])
        const entry = changedEntry(await logOf(head.id))
        expect((metadataOf(entry).items as { rows: unknown[] }).rows).toHaveLength(50)
        expect(metadataOf(entry).changes).toHaveProperty('fields')
        expect(Buffer.byteLength(JSON.stringify(entry))).toBeLessThan(32 * 1024)
    })
})

const dropAccount = (id: string) => drop(ACCOUNTS, id)
const inUse = (message: string) => ({ code: 'rejected', reason: 'account_in_use', message })

const ONE_PRODUCT =
    'This account is used by 1 product or service and cannot be deleted. Make it inactive instead.'
const TWO_PRODUCTS =
    'This account is used by 2 products and services and cannot be deleted. Make it inactive instead.'
const liability = () => accountOf('other_current_liability', 'sales_tax_payable')
const addAgency = async (account: string, set: Row = {}) =>
    (await server.records.create('books/tax_agencies', agencyRow(main, account, set))).id

describe('the accounts of products and tax agencies', () => {
    test('a product holds its income and expense account, also while it is not purchased', async () => {
        const [income, expense] = [await incomeAccount(), await expenseAccount()]
        await addService({ income_account: income, expense_account: expense })
        await expect(dropAccount(income)).rejects.toMatchObject(inUse(ONE_PRODUCT))
        await expect(dropAccount(expense)).rejects.toMatchObject(inUse(ONE_PRODUCT))
        await addService({ income_account: income })
        await expect(dropAccount(income)).rejects.toMatchObject(inUse(TWO_PRODUCTS))
    })

    test('a product does not hold the type or the active state', async () => {
        const account = await incomeAccount()
        await addService({ income_account: account })
        await change(ACCOUNTS, account, { inactive: true })
        await change(ACCOUNTS, account, {
            type: 'other_income',
            detail_type: 'interest_earned',
        })
    })

    test('a tax agency holds its account', async () => {
        const account = await liability()
        const first = await addAgency(account, { inactive: true })
        await expect(dropAccount(account)).rejects.toMatchObject(
            inUse(
                'This account is the liability account of 1 tax agency and cannot be deleted. Choose another account for the agency first.'
            )
        )
        await addAgency(account, { inactive: true })
        await expect(dropAccount(account)).rejects.toMatchObject(
            inUse(
                'This account is the liability account of 2 tax agencies and cannot be deleted. Choose another account for them first.'
            )
        )
        await expect(
            change(ACCOUNTS, account, { type: 'equity', detail_type: 'owners_equity' })
        ).rejects.toMatchObject(
            refused(
                'account_type',
                'This account is the liability account of a tax agency, so it stays an Other current liability account.',
                'type'
            )
        )
        await change(ACCOUNTS, account, { inactive: true })
        await drop('books/tax_agencies', first)
    })

    test('an active tax agency holds the active state', async () => {
        const account = await liability()
        await addAgency(account)
        await expect(change(ACCOUNTS, account, { inactive: true })).rejects.toMatchObject(
            refused(
                'account_inactive',
                'This account is the liability account of an active tax agency. Choose another account for the agency or make the agency inactive first.',
                'inactive'
            )
        )
    })

    test('the refusals of a delete come in the order: lines, products, agencies, sub-accounts', async () => {
        const account = await liability()
        const agency = await addAgency(account)
        const child = await accountOf('other_current_liability', 'sales_tax_payable', main, {
            parent: account,
        })
        const entry = await server.records.create('books/journal_entries', entryRow(main))
        const line = await server.records.create(
            'books/journal_lines',
            lineRow(main, entry.id, account)
        )
        const product = await addService()
        await server.records.update(PRODUCTS, product, {
            purchases: true,
            expense_account: account,
        })
        await expect(dropAccount(account)).rejects.toThrow('journal lines')
        await server.records.delete('books/journal_lines', line.id)
        await expect(dropAccount(account)).rejects.toThrow('1 product or service')
        await drop(PRODUCTS, product)
        await expect(dropAccount(account)).rejects.toThrow('1 tax agency')
        await drop('books/tax_agencies', agency)
        await expect(dropAccount(account)).rejects.toThrow('sub-accounts')
        await dropAccount(child)
        await dropAccount(account)
    })
})
