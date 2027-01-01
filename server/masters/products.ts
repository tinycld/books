// The checks of each write of a product and of an item of a bundle, also of server code, the fields that only the
// server writes, and the one entry of the log of a save. `live.ts` asks before this file whether the caller may write.
// The order of the two `beforeCommit` hooks matters: such a hook cannot write a collection whose hook had its turn, so
// the hook of the items, which writes the bundle, comes before the hook of the products

import { type Change, hooks, reject, type Tx } from 'ferrobase:server'
import { EXPENSE_ACCOUNT_INACTIVE, EXPENSE_ACCOUNT_MISSING } from '@tinycld/books/shared/party-messages'
import * as messages from '@tinycld/books/shared/product-messages'
import { nameKey, sortName } from '@tinycld/books/shared/name-keys'
import { auditEvent, viaOf } from '@tinycld/core/server/audit'
import { keepBook, otherBook, requireName } from './checks'
import { setCode } from './codes'
import { productUses } from './uses'

const PRODUCTS = 'books/products'
const ITEMS = 'books/bundle_items'

// The separator of a sort key: below each character that `sortName` keeps
const BEFORE_ID = '\u001f'
/** The most rows of items in one entry of the log. */
const NOTED_ITEMS = 50
// A longer text is cut in the log. So short that the largest entry of a save stays below 32 KiB, also when each
// character takes 6 bytes in JSON
const LOGGED_TEXT = 400

const LOGGED = [
    'name',
    'code',
    'type',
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
] as const

interface Product {
    id: string
    book: string
    type: string
    name: string
    code?: string | null
    price?: number | null
    income_account?: string | null
    taxable?: boolean | null
    purchases?: boolean | null
    purchase_description?: string | null
    cost?: number | null
    expense_account?: string | null
    currency?: string | null
    name_key?: string | null
    sort_key?: string | null
    asset_account?: string | null
    preferred_vendor?: string | null
    reorder_point?: number | null
    opening_quantity?: number | null
    opening_value?: number | null
    opening_date?: string | null
}

interface Item {
    id: string
    book: string
    bundle: string
    product: string
    quantity: number
    position?: number | null
}

const refuse = (field: string, message: string) =>
    reject('product_invalid', message, { field })

// A bundle stays a bundle, and only a new product is one. Inventory has no stock yet
function checkType(record: { type: string }, old?: { type: string }) {
    if (record.type === 'inventory') throw refuse('type', messages.INVENTORY_LATER)
    if (!old || old.type === record.type) return
    if (old.type === 'bundle') throw refuse('type', messages.BUNDLE_TYPE_FIXED)
    if (record.type === 'bundle') throw refuse('type', messages.BUNDLE_ONLY_NEW)
}

function checkStockFields(record: Product) {
    const fields = [
        'asset_account',
        'reorder_point',
        'opening_quantity',
        'opening_value',
        'opening_date',
    ] as const
    const set = fields.find(field => record[field])
    if (set) throw refuse(set, messages.STOCK_FIELDS_INVENTORY)
}

async function checkPreferredVendor(db: Tx, record: Product, old?: Product) {
    const field = 'preferred_vendor'
    const id = record.preferred_vendor
    if (!id || id === old?.preferred_vendor) return
    const vendor = await db.get('books/vendors', id, { fields: ['book'] })
    if (vendor === null) throw refuse(field, messages.PREFERRED_VENDOR_MISSING)
    if (vendor.book !== record.book) throw otherBook(field)
}

function checkBundle(record: Product) {
    if (record.taxable) throw refuse('taxable', messages.BUNDLE_NOT_TAXABLE)
    const own = [
        'price',
        'cost',
        'income_account',
        'expense_account',
        'purchase_description',
        'purchases',
    ] as const
    const set = own.find(field => record[field])
    if (set) throw refuse(set, messages.BUNDLE_HAS_NO_OWN)
}

const accountOf = (db: Tx, id: string) =>
    db.get('books/accounts', id, { fields: ['book', 'inactive', 'type'] })

// A product keeps an account that became inactive: the check is of an account that the write sets or changes
async function checkIncomeAccount(db: Tx, record: Product, old?: Product) {
    const field = 'income_account'
    const id = record.income_account
    if (!id) throw refuse(field, messages.INCOME_ACCOUNT_REQUIRED)
    if (id === old?.income_account) return
    const account = await accountOf(db, id)
    if (account === null) throw refuse(field, messages.INCOME_ACCOUNT_MISSING)
    if (account.book !== record.book) throw otherBook(field)
    if (account.inactive) throw refuse(field, messages.INCOME_ACCOUNT_INACTIVE)
    if (account.type !== 'income' && account.type !== 'other_income') {
        throw refuse(field, messages.INCOME_ACCOUNT_TYPE)
    }
}

// While purchasing is off, the account is kept as it is: only its book is checked
async function checkExpenseAccount(db: Tx, record: Product, old?: Product) {
    const field = 'expense_account'
    const id = record.expense_account
    if (!id) {
        if (record.purchases) throw refuse(field, messages.EXPENSE_ACCOUNT_REQUIRED)
        return
    }
    const turnsOn = record.purchases && !old?.purchases
    if (id === old?.expense_account && !turnsOn) return
    const account = await accountOf(db, id)
    if (account === null) throw refuse(field, EXPENSE_ACCOUNT_MISSING)
    if (account.book !== record.book) throw otherBook(field)
    if (!record.purchases) return
    if (account.inactive) throw refuse(field, EXPENSE_ACCOUNT_INACTIVE)
    if (account.type === 'accounts_receivable' || account.type === 'accounts_payable') {
        throw refuse(field, messages.PRODUCT_EXPENSE_ACCOUNT_LEDGER)
    }
}

// The unique index holds the names too, but its refusal names a field that no client writes
async function checkName(db: Tx, record: Product, old?: Product) {
    record.name_key = nameKey(record.name)
    if (record.name_key === old?.name_key) return
    const found = await db.find(PRODUCTS, {
        where: {
            book: { _eq: record.book },
            name_key: { _eq: record.name_key },
            id: { _neq: record.id },
        },
        fields: ['book'],
        limit: 1,
    })
    if (found.length > 0) {
        throw reject('product_name', messages.productNameTaken(record.name), { field: 'name' })
    }
}

async function checkProduct(db: Tx, record: Product, old?: Product) {
    // An empty choice is none: the database takes null for none, and no empty text
    record.income_account ||= null
    record.expense_account ||= null
    record.asset_account ||= null
    record.preferred_vendor ||= null
    record.name = requireName('name', record.name)
    checkType(record, old)
    checkStockFields(record)
    await checkPreferredVendor(db, record, old)
    if (record.type === 'bundle') {
        checkBundle(record)
    } else {
        await checkIncomeAccount(db, record, old)
        await checkExpenseAccount(db, record, old)
    }
    await checkName(db, record, old)
    await setCode(db, 'product', record, record.name, old)
    record.sort_key = `${sortName(record.name)}${BEFORE_ID}${record.id}`
}

hooks.before(PRODUCTS, 'create', async ({ record, db }) => {
    const [settings] = await db.find('books/settings', {
        where: { book: { _eq: record.book } },
        fields: ['currency'],
        limit: 1,
    })
    if (settings) record.currency = settings.currency
    await checkProduct(db, record)
})

hooks.before(PRODUCTS, 'update', async ({ record, old, db }) => {
    keepBook(record, old)
    await checkProduct(db, record, old)
})

hooks.before(PRODUCTS, 'delete', async ({ record, db }) => {
    for (const use of productUses) {
        const count = await use.count(db, record.id)
        if (count > 0) throw reject('product_in_use', use.message(count))
    }
})

async function checkItem(db: Tx, record: Item, old?: Item) {
    const bundle = await db.get(PRODUCTS, record.bundle, { fields: ['book', 'type'] })
    if (bundle === null) throw refuse('bundle', messages.ITEM_NEEDS_BUNDLE)
    // Before a text that says something of the bundle
    if (bundle.book !== record.book) throw otherBook('bundle')
    if (bundle.type !== 'bundle') throw refuse('bundle', messages.ITEM_NEEDS_BUNDLE)
    const product = await db.get(PRODUCTS, record.product, {
        fields: ['book', 'type', 'inactive', 'name'],
    })
    if (product === null) throw refuse('product', messages.ITEM_PRODUCT_MISSING)
    if (product.book !== record.book) throw otherBook('product')
    if (product.type === 'bundle') throw refuse('product', messages.ITEM_IS_BUNDLE)
    if (product.inactive && record.product !== old?.product) {
        throw refuse('product', messages.inactiveItemMessage(product.name))
    }
}

function keepItem(record: Item, old: Item) {
    keepBook(record, old)
    if (record.bundle !== old.bundle) throw refuse('bundle', messages.ITEM_STAYS_IN_BUNDLE)
}

hooks.before(ITEMS, 'create', ({ record, db }) => checkItem(db, record))

hooks.before(ITEMS, 'update', async ({ record, old, db }) => {
    keepItem(record, old)
    await checkItem(db, record, old)
})

const valuesOf = (item: Item) => ({
    product: item.product,
    quantity: item.quantity,
    position: item.position ?? 0,
})

/** What the log says of one changed row, or null when no value that it names changed. */
function noteOf({ record, old }: Change<typeof ITEMS>) {
    const is = record && valuesOf(record)
    const was = old && valuesOf(old)
    if (is === null) return was && { op: 'delete', ...was }
    if (was === null) return { op: 'create', ...is }
    const same =
        is.product === was.product &&
        is.quantity === was.quantity &&
        is.position === was.position
    return same ? null : { op: 'update', ...is, old: was }
}

async function countItems(db: Tx, bundle: string) {
    const [found] = await db.sql<{ count: number }>`
        SELECT count(*) AS "count" FROM "books_bundle_items" INDEXED BY "ix_books_bundle_items:bundle,position"
        WHERE "bundle" = ${bundle}`
    return found?.count ?? 0
}

// One run for all rows of a write, so that its cost is one time for each bundle
hooks.beforeCommit(ITEMS, async ({ changes, user, db }) => {
    const ofBundle = new Map<string, Change<typeof ITEMS>[]>()
    for (const change of changes as readonly Change<typeof ITEMS>[]) {
        // A delete and a new insert of one id are one change, which runs no update hook
        if (change.record !== null && change.old !== null) keepItem(change.record, change.old)
        const row = change.record ?? change.old
        if (row === null) continue
        const group = ofBundle.get(row.bundle)
        if (group) group.push(change)
        else ofBundle.set(row.bundle, [change])
    }
    for (const [bundle, group] of ofBundle) {
        // A bundle that is gone takes its rows with it
        if ((await db.get(PRODUCTS, bundle, { fields: ['book'] })) === null) continue
        if ((await countItems(db, bundle)) > messages.MAX_BUNDLE_ITEMS) {
            throw reject('bundle_item_limit', messages.BUNDLE_ITEM_LIMIT)
        }
        if (user === null) continue
        const notes = group
            .flatMap(change => noteOf(change) ?? [])
            .sort((a, b) => a.position - b.position)
        if (notes.length === 0) continue
        const items_note = {
            rows: notes.slice(0, NOTED_ITEMS),
            others: Math.max(0, notes.length - NOTED_ITEMS),
        }
        await db.update(PRODUCTS, bundle, { items_note }, { record: false })
    }
})

/** A value as it is compared: an empty text is none. */
function plain(value: unknown) {
    if (value === undefined || value === '') return null
    return typeof value === 'object' && value !== null ? JSON.stringify(value) : value
}

const cut = (value: unknown) =>
    typeof value === 'string' ? [...value].slice(0, LOGGED_TEXT).join('') : value

/** The fields that differ, each with its two values. A new or a deleted record has no empty values. */
function changesOf(record: object | null, old: object | null) {
    const is = new Map(Object.entries(record ?? {}))
    const was = new Map(Object.entries(old ?? {}))
    return Object.fromEntries(
        LOGGED.flatMap(field => {
            const before = plain(was.get(field))
            const after = plain(is.get(field))
            if (before === after || (!before && !after)) return []
            return [[field, { old: cut(before), new: cut(after) }] as const]
        })
    )
}

function verbOf(old: object | null, record: object | null) {
    if (old === null) return 'created'
    return record === null ? 'deleted' : 'updated'
}

// One save of a person is one entry of the log, with the rows of the items of a bundle
hooks.beforeCommit(PRODUCTS, async ({ changes, user, db }) => {
    for (const { id, record, old } of changes as readonly Change<typeof PRODUCTS>[]) {
        // A delete and a new insert of one id are one change, which runs no update hook
        if (record !== null && old !== null) {
            keepBook(record, old)
            checkType(record, old)
        }
        const row = record ?? old
        if (user === null || row === null) continue
        const items = record?.items_note ?? null
        if (items !== null) {
            await db.update(PRODUCTS, id, { items_note: null }, { record: false })
        }
        const fields = changesOf(record, old)
        const isUnchanged = record !== null && old !== null && items === null
        if (isUnchanged && Object.keys(fields).length === 0) continue
        await auditEvent(db, {
            key: null,
            verb: verbOf(old, record),
            resourceType: PRODUCTS,
            resourceId: id,
            label: row.name,
            actor: user.id,
            via: viaOf(user.session),
            // The history of a deleted record finds the book here
            metadata: { book: row.book, changes: fields, items },
        })
    }
})
