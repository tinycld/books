// The checks of each write of a customer and of a vendor, also of server code, and the fields that only the server
// writes. `live.ts` asks before this file whether the caller may write

import { type Change, hooks, reject, type Tx } from 'ferrobase:server'
import { nameKey, sortName } from '@tinycld/books/shared/name-keys'
import {
    activeSubCustomers,
    customerNameTaken,
    DEFAULT_TAX_INACTIVE,
    DEFAULT_TAX_MISSING,
    EXEMPTION_REASON_REQUIRED,
    EXPENSE_ACCOUNT_INACTIVE,
    EXPENSE_ACCOUNT_LEDGER,
    EXPENSE_ACCOUNT_MISSING,
    HAS_SUB_CUSTOMERS,
    LINKS_KEPT,
    PARENT_ACTIVE_FIRST,
    PARENT_INACTIVE,
    PARENT_LOCKED,
    PARENT_MISSING,
    PARENT_NOT_TOP_LEVEL,
    PARENT_SELF,
    TAX_ID_DIGITS,
    TAX_ID_TYPE_REQUIRED,
    vendorNameTaken,
} from '@tinycld/books/shared/party-messages'
import { dashTaxID, normalizeTaxID, type TaxIdType } from '@tinycld/books/shared/tax-id'
import {
    checkAddress,
    checkEmail,
    checkWebsite,
    keepBook,
    otherBook,
    refuse,
    requireName,
} from './checks'
import { setCode } from './codes'
import { clearExpenseAccount, clearPreferredVendor, hasCleared, partyUses } from './uses'

// The separators of a sort key: below each character that `sortName` keeps
const BEFORE_ID = '\u001f'
const BEFORE_CHILD = '\u001e'

interface Party {
    id: string
    book: string
    display_name: string
    code?: string | null
    email?: string | null
    website?: string | null
    inactive?: boolean | null
    name_key?: string | null
    sort_key?: string | null
    terms?: string | null
}

interface Customer extends Party {
    parent?: string | null
    billing_address?: unknown
    shipping_address?: unknown
    tax_exempt?: boolean | null
    exemption_reason?: string | null
    default_tax_rate?: string | null
}

interface Vendor extends Party {
    address?: unknown
    expense_account?: string | null
    legal_name?: string | null
    tax_id_type?: string | null
    tax_id?: string | null
}

const inactiveRefusal = (message: string) => reject('party_inactive', message)

const ownSortKey = (record: Party) => `${sortName(record.display_name)}${BEFORE_ID}${record.id}`

// An empty choice is none: the database takes null for none, and no empty text
function checkParty(record: Party) {
    record.terms ||= null
    record.display_name = requireName('display_name', record.display_name)
    checkEmail(record)
    checkWebsite(record)
}

async function countSubCustomers(db: Tx, parent: string, activeOnly = false) {
    const [found] = await db.aggregate('books/customers', {
        where: { parent: { _eq: parent }, ...(activeOnly && { inactive: { _eq: false } }) },
        measures: [{ fn: 'count', as: 'count' }],
    })
    return Number(found?.values.count ?? 0)
}

// One level of sub-customers, and no active customer below an inactive one
async function checkParent(db: Tx, record: Customer, old?: Customer) {
    const id = record.parent
    if (!id) return
    if (id === record.id) throw refuse('parent', PARENT_SELF)
    const moved = !old || id !== old.parent
    if (!moved && !(old.inactive && !record.inactive)) return
    const parent = await db.get('books/customers', id, {
        fields: ['book', 'parent', 'inactive'],
    })
    if (parent === null) throw refuse('parent', PARENT_MISSING)
    if (parent.book !== record.book) throw otherBook('parent')
    if (moved) {
        if (parent.parent) throw refuse('parent', PARENT_NOT_TOP_LEVEL)
        if (old && (await countSubCustomers(db, record.id)) > 0) {
            throw refuse('parent', PARENT_LOCKED)
        }
    }
    if (record.inactive || !parent.inactive) return
    // Only Make active keeps the parent it had: the parent is not what the person picked, so no field is named
    if (!moved) throw inactiveRefusal(PARENT_ACTIVE_FIRST)
    throw refuse('parent', PARENT_INACTIVE)
}

// A default that became inactive stays: the check is of a default that the write sets or changes
async function checkSalesTax(db: Tx, record: Customer, old?: Customer) {
    record.exemption_reason ||= null
    if (record.tax_exempt && !record.exemption_reason) {
        throw refuse('exemption_reason', EXEMPTION_REASON_REQUIRED)
    }
    const id = record.default_tax_rate
    if (!id || id === old?.default_tax_rate) return
    const rate = await db.get('books/tax_rates', id, { fields: ['book', 'inactive'] })
    if (rate === null) throw refuse('default_tax_rate', DEFAULT_TAX_MISSING)
    if (rate.book !== record.book) throw otherBook('default_tax_rate')
    if (rate.inactive) throw refuse('default_tax_rate', DEFAULT_TAX_INACTIVE)
}

// The unique indexes hold the names too, but their refusal names a field that no client writes. The one writer runs
// the hook, so no other write comes between the read and the write
async function checkCustomerName(db: Tx, record: Customer, old?: Customer) {
    record.name_key = `${record.parent ?? ''}:${nameKey(record.display_name)}`
    if (record.name_key === old?.name_key) return
    const found = await db.find('books/customers', {
        where: {
            book: { _eq: record.book },
            name_key: { _eq: record.name_key },
            id: { _neq: record.id },
        },
        fields: ['book'],
        limit: 1,
    })
    if (found.length > 0) {
        const message = customerNameTaken(record.display_name)
        throw reject('party_name', message, { field: 'display_name' })
    }
}

async function setSortKey(db: Tx, record: Customer) {
    const own = ownSortKey(record)
    if (!record.parent) {
        record.sort_key = own
        return
    }
    const parent = await db.get('books/customers', record.parent, { fields: ['sort_key'] })
    record.sort_key = `${parent?.sort_key ?? ''}${BEFORE_CHILD}${own}`
}

async function checkCustomer(db: Tx, record: Customer, old?: Customer) {
    record.parent ||= null
    record.default_tax_rate ||= null
    checkParty(record)
    await checkParent(db, record, old)
    checkAddress('billing_address', record.billing_address)
    checkAddress('shipping_address', record.shipping_address)
    await checkSalesTax(db, record, old)
    await checkCustomerName(db, record, old)
    await setCode(db, 'customer', record, record.display_name, old)
    await setSortKey(db, record)
}

/**
 * The keys of the sub-customers start with that of their parent. One statement moves them all: a write of each would
 * be too long for a hook (G199). It skips no check, because `sort_key` is derived from names that were checked, and it
 * writes no entry of the log, because no field of a person changes. It runs after the checks of the parent, the live
 * check first. `substr` counts characters, not units of UTF-16
 */
async function moveSubCustomers(db: Tx, record: Customer, old: Customer) {
    if (record.parent || old.parent || record.sort_key === old.sort_key) return
    const after = [...(old.sort_key ?? '')].length + 1
    await db.sql`
        UPDATE "books_customers" INDEXED BY "ix_books_customers:parent"
        SET "sort_key" = ${record.sort_key ?? ''} || substr("sort_key", ${after})
        WHERE "parent" = ${record.id}`
}

function checkTaxID(record: Vendor) {
    record.legal_name = record.legal_name?.trim() ?? null
    record.tax_id_type ||= null
    const raw = record.tax_id?.trim() ?? ''
    if (raw === '') {
        record.tax_id = null
        return
    }
    const digits = normalizeTaxID(raw)
    if (digits === null) throw refuse('tax_id', TAX_ID_DIGITS)
    if (!record.tax_id_type) throw refuse('tax_id_type', TAX_ID_TYPE_REQUIRED)
    record.tax_id = dashTaxID(digits, record.tax_id_type as TaxIdType)
}

// A vendor keeps an account that became inactive: the check is of an account that the write sets or changes
async function checkExpenseAccount(db: Tx, record: Vendor, old?: Vendor) {
    const id = record.expense_account
    if (!id || id === old?.expense_account) return
    const field = 'expense_account'
    const account = await db.get('books/accounts', id, { fields: ['book', 'inactive', 'type'] })
    if (account === null) throw refuse(field, EXPENSE_ACCOUNT_MISSING)
    if (account.book !== record.book) throw otherBook(field)
    if (account.inactive) throw refuse(field, EXPENSE_ACCOUNT_INACTIVE)
    if (account.type === 'accounts_receivable' || account.type === 'accounts_payable') {
        throw refuse(field, EXPENSE_ACCOUNT_LEDGER)
    }
}

async function checkVendorName(db: Tx, record: Vendor, old?: Vendor) {
    record.name_key = nameKey(record.display_name)
    if (record.name_key === old?.name_key) return
    const found = await db.find('books/vendors', {
        where: {
            book: { _eq: record.book },
            name_key: { _eq: record.name_key },
            id: { _neq: record.id },
        },
        fields: ['book'],
        limit: 1,
    })
    if (found.length > 0) {
        const message = vendorNameTaken(record.display_name)
        throw reject('party_name', message, { field: 'display_name' })
    }
}

async function checkVendor(db: Tx, record: Vendor, old?: Vendor) {
    record.expense_account ||= null
    checkParty(record)
    checkAddress('address', record.address)
    checkTaxID(record)
    await checkExpenseAccount(db, record, old)
    await checkVendorName(db, record, old)
    await setCode(db, 'vendor', record, record.display_name, old)
    record.sort_key = ownSortKey(record)
}

async function checkUses(db: Tx, party: 'customer' | 'vendor', record: Party) {
    for (const use of partyUses) {
        if (use.party === party && (await use.has(db, record.id))) {
            throw reject('party_in_use', use.message(record.display_name))
        }
    }
}

hooks.before('books/customers', 'create', ({ record, db }) => checkCustomer(db, record))

hooks.before('books/customers', 'update', async ({ record, old, db }) => {
    keepBook(record, old)
    await checkCustomer(db, record, old)
    if (record.inactive && !old.inactive) {
        const active = await countSubCustomers(db, record.id, true)
        if (active > 0) throw inactiveRefusal(activeSubCustomers(active))
    }
    await moveSubCustomers(db, record, old)
})

hooks.before('books/customers', 'delete', async ({ record, db }) => {
    if ((await countSubCustomers(db, record.id)) > 0) {
        throw reject('party_in_use', HAS_SUB_CUSTOMERS)
    }
    await checkUses(db, 'customer', record)
})

hooks.before('books/vendors', 'create', ({ record, db }) => checkVendor(db, record))

hooks.before('books/vendors', 'update', async ({ record, old, db }) => {
    keepBook(record, old)
    await checkVendor(db, record, old)
})

hooks.before('books/vendors', 'delete', async ({ record, db }) => {
    await checkUses(db, 'vendor', record)
    await clearPreferredVendor(db, record.id)
})

// After the checks of the delete of an account: a vendor that names it loses the name, and the delete goes on
hooks.before('books/accounts', 'delete', ({ record, db }) => clearExpenseAccount(db, record.id))

// A delete and an insert of one id in one write are one change, which the log calls `updated`: the links that the
// delete cleared would have no trace. This hook is before that of the log, which takes the note
for (const collection of ['books/accounts', 'books/vendors'] as const) {
    hooks.beforeCommit(collection, async ({ changes }) => {
        for (const { id, record } of changes) {
            if (record !== null && (await hasCleared(collection, id))) {
                throw reject('cleared_links', LINKS_KEPT)
            }
        }
    })
}

// A delete and a new insert of one id are one change, which runs no update hook
for (const collection of ['books/customers', 'books/vendors'] as const) {
    hooks.beforeCommit(collection, async ({ changes }) => {
        for (const { record, old } of changes as readonly Change<typeof collection>[]) {
            if (record !== null && old !== null) keepBook(record, old)
        }
    })
}
