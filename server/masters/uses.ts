// What holds a customer or a vendor, and what loses its link to a record that is deleted

import type { Tx } from 'ferrobase:server'
import { productOnBundlesMessage } from '@tinycld/books/shared/product-messages'

export interface PartyUse {
    party: 'customer' | 'vendor'
    has: (db: Tx, id: string) => Promise<boolean>
    message: (name: string) => string
}

// The order is the order of the refusals. Each area of documents adds its records here
export const partyUses: readonly PartyUse[] = []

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
// delete notes it, and the hook of the log takes it in the same write
const cleared = new Map<string, Record<string, number>>()

export function noteCleared(id: string, name: string, count: number) {
    if (count > 0) cleared.set(id, { [name]: count })
    else cleared.delete(id)
}

export function takeCleared(id: string) {
    const found = cleared.get(id)
    cleared.delete(id)
    return found
}

// A link that a delete clears is `restrict` with one set statement here: a `setNull` of the database runs the hooks of
// each row, and past some rows the write is too long (G199). The statements run no rule and no hook, and write no entry
// of the log for a row. That is safe: the caller passed the checks of the delete of the named record, the live check
// first, and each row only loses a link to a record that goes

export async function clearExpenseAccount(db: Tx, account: string) {
    const [found] = await db.sql<{ count: number }>`
        SELECT count(*) AS "count" FROM "books_vendors" INDEXED BY "ix_books_vendors:expense_account"
        WHERE "expense_account" = ${account}`
    await db.sql`
        UPDATE "books_vendors" INDEXED BY "ix_books_vendors:expense_account"
        SET "expense_account" = NULL WHERE "expense_account" = ${account}`
    noteCleared(account, 'cleared_vendors', found?.count ?? 0)
}

export async function clearPreferredVendor(db: Tx, vendor: string) {
    const [found] = await db.sql<{ count: number }>`
        SELECT count(*) AS "count" FROM "books_products" INDEXED BY "ix_books_products:preferred_vendor"
        WHERE "preferred_vendor" = ${vendor}`
    await db.sql`
        UPDATE "books_products" INDEXED BY "ix_books_products:preferred_vendor"
        SET "preferred_vendor" = NULL WHERE "preferred_vendor" = ${vendor}`
    noteCleared(vendor, 'cleared_products', found?.count ?? 0)
}
