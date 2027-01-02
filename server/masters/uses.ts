// What holds a customer or a vendor, and what loses its link to a record that is deleted

import { kv, reject, type Tx } from 'ferrobase:server'
import { partyOnLines } from '@tinycld/books/shared/party-messages'
import { productOnBundlesMessage } from '@tinycld/books/shared/product-messages'
import {
    accountOfTooManyVendors,
    rateDefaultOfTooMany,
    vendorOfTooManyProducts,
} from '@tinycld/books/shared/too-many-messages'
import { isCustomerOnLines, isVendorOnLines } from '../ledger/sql'

export interface PartyUse {
    party: 'customer' | 'vendor'
    has: (db: Tx, id: string) => Promise<boolean>
    message: (name: string) => string
}

// The order is the order of the refusals. Each area of documents adds its records here, before the journal lines
export const partyUses: readonly PartyUse[] = [
    // A draft line holds its party as a posted one does
    { party: 'customer', has: isCustomerOnLines, message: partyOnLines },
    { party: 'vendor', has: isVendorOnLines, message: partyOnLines },
]

export interface ProductUse {
    count: (db: Tx, id: string) => Promise<number>
    message: (count: number) => string
}

// The order is the order of the refusals. Each area of documents adds its records here
export const productUses: readonly ProductUse[] = [
    {
        // The bundles, not the rows: one product can be on two rows of a bundle
        count: async (db, id) => {
            const [found] = await db.sql<{ count: number }>`
                SELECT count(DISTINCT "bundle") AS "count" FROM "books_bundle_items"
                INDEXED BY "ix_books_bundle_items:product" WHERE "product" = ${id}`
            return found?.count ?? 0
        },
        message: productOnBundlesMessage,
    },
]

// How many links the delete of a record cleared, for the entry of the log of that record. The `before` hook of the
// delete notes it, and the hook of the log takes it in the same write. The note is in `kv`, which is part of the
// transaction: a write that fails leaves none, and the module keeps nothing

export type Cleared = 'books/accounts' | 'books/vendors' | 'books/tax_rates'

const keyOf = (collection: Cleared, id: string) => `cleared:${collection}:${id}`

async function noteCleared(collection: Cleared, id: string, name: string, count: number) {
    if (count > 0) await kv.set(keyOf(collection, id), { [name]: count })
}

export async function hasCleared(collection: Cleared, id: string) {
    return (await kv.get(keyOf(collection, id))) !== null
}

export async function takeCleared(collection: Cleared, id: string) {
    const key = keyOf(collection, id)
    const found = await kv.get<Record<string, number>>(key)
    if (found !== null) await kv.delete(key)
    return found
}

// A link that a delete clears is `restrict` with one set statement here: a `setNull` of the database runs the hooks of
// each row, and past some rows the write is too long (G199). The statements run no rule and no hook, and write no entry
// of the log for a row. That is safe: the caller passed the checks of the delete of the named record, the live check
// first, and each row only loses a link to a record that goes

// The statement of more rows can pass the time of the hook of the delete on a slower server, and that refusal says
// nothing to a person. The count reads the index of the link only
const MOST_CLEARED = 2000

function refuseTooMany(count: number, message: (count: number) => string) {
    if (count > MOST_CLEARED) throw reject('too_many_links', message(count))
}

export async function clearExpenseAccount(db: Tx, account: string) {
    const [found] = await db.sql<{ count: number }>`
        SELECT count(*) AS "count" FROM "books_vendors" INDEXED BY "ix_books_vendors:expense_account"
        WHERE "expense_account" = ${account}`
    refuseTooMany(found?.count ?? 0, accountOfTooManyVendors)
    await db.sql`
        UPDATE "books_vendors" INDEXED BY "ix_books_vendors:expense_account"
        SET "expense_account" = NULL WHERE "expense_account" = ${account}`
    await noteCleared('books/accounts', account, 'cleared_vendors', found?.count ?? 0)
}

/** The groups that have a rate, and the name of one of them. */
export async function groupsWith(db: Tx, rate: string, { activeOnly }: { activeOnly: boolean }) {
    const [found] = await db.sql<{ count: number; name: string | null }>`
        SELECT count(*) AS "count", min(g."name") AS "name"
        FROM "books_tax_rate_components" AS c INDEXED BY "ix_books_tax_rate_components:rate"
        CROSS JOIN "books_tax_rates" AS g ON g."id" = c."parent"
        WHERE c."rate" = ${rate} AND (${activeOnly ? 1 : 0} = 0 OR g."inactive" IS NOT TRUE)`
    return { count: found?.count ?? 0, name: found?.name ?? '' }
}

export async function clearDefaultTaxRate(db: Tx, rate: string) {
    const [found] = await db.sql<{ count: number }>`
        SELECT count(*) AS "count" FROM "books_customers" INDEXED BY "ix_books_customers:default_tax_rate"
        WHERE "default_tax_rate" = ${rate}`
    refuseTooMany(found?.count ?? 0, rateDefaultOfTooMany)
    await db.sql`
        UPDATE "books_customers" INDEXED BY "ix_books_customers:default_tax_rate"
        SET "default_tax_rate" = NULL WHERE "default_tax_rate" = ${rate}`
    await noteCleared('books/tax_rates', rate, 'cleared_customers', found?.count ?? 0)
}

export async function clearPreferredVendor(db: Tx, vendor: string) {
    const [found] = await db.sql<{ count: number }>`
        SELECT count(*) AS "count" FROM "books_products" INDEXED BY "ix_books_products:preferred_vendor"
        WHERE "preferred_vendor" = ${vendor}`
    refuseTooMany(found?.count ?? 0, vendorOfTooManyProducts)
    await db.sql`
        UPDATE "books_products" INDEXED BY "ix_books_products:preferred_vendor"
        SET "preferred_vendor" = NULL WHERE "preferred_vendor" = ${vendor}`
    await noteCleared('books/vendors', vendor, 'cleared_products', found?.count ?? 0)
}
