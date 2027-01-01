// What holds an account: nothing that holds one lets it go. Each later area adds its records here

import type { Address, Tx } from 'ferrobase:server'
import {
    ACCOUNT_AGENCY_ACTIVE,
    ACCOUNT_AGENCY_TYPE,
    accountDeleteLinesMessage,
    accountUsedByAgenciesMessage,
    accountUsedByProductsMessage,
} from '@tinycld/books/shared/account-messages'

export interface AccountUse {
    collection: Address
    /** The refusal of the delete when one record names the account, and when more do */
    one: string
    many: (count: number) => string
    count: (db: Tx, account: string) => Promise<number>
    /** Why the type of the account stays, or null */
    typeLock?: (db: Tx, account: string) => Promise<string | null>
    /** Why the account stays active, or null */
    inactiveLock?: (db: Tx, account: string) => Promise<string | null>
}

// A raw read, because `db.aggregate` cannot name an index, and with old statistics it can read each line (G215). It
// reads past the rules, which a hook does too, and gives a count only
export async function countLines(db: Tx, account: string) {
    const [found] = await db.sql<{ lines: number }>`
        SELECT count(*) AS "lines" FROM "books_journal_lines" INDEXED BY "ix_books_journal_lines:account,date"
        WHERE "account" = ${account}`
    return found?.lines ?? 0
}

// `UNION` counts a product that names the account in two fields one time. Each part names its index (G215): without it
// the planner can read each product of the book
async function countProducts(db: Tx, account: string) {
    const [found] = await db.sql<{ count: number }>`
        SELECT count(*) AS "count" FROM (
            SELECT "id" FROM "books_products" INDEXED BY "ix_books_products:income_account"
            WHERE "income_account" = ${account}
            UNION
            SELECT "id" FROM "books_products" INDEXED BY "ix_books_products:expense_account"
            WHERE "expense_account" = ${account}
            UNION
            SELECT "id" FROM "books_products" INDEXED BY "ix_books_products:asset_account"
            WHERE "asset_account" = ${account}
        )`
    return found?.count ?? 0
}

// The index is named (G215), so that the count reads only the agencies of the account
async function countAgencies(db: Tx, account: string) {
    const [found] = await db.sql<{ count: number; active: number | null }>`
        SELECT count(*) AS "count", sum("inactive" IS NOT TRUE) AS "active"
        FROM "books_tax_agencies" INDEXED BY "ix_books_tax_agencies:account"
        WHERE "account" = ${account}`
    return { count: found?.count ?? 0, active: found?.active ?? 0 }
}

// The order is the order of the refusals
export const accountUses: readonly AccountUse[] = [
    {
        collection: 'books/journal_lines',
        one: accountDeleteLinesMessage(1),
        many: accountDeleteLinesMessage,
        count: countLines,
    },
    {
        collection: 'books/products',
        one: accountUsedByProductsMessage(1),
        many: accountUsedByProductsMessage,
        count: countProducts,
    },
    {
        collection: 'books/tax_agencies',
        one: accountUsedByAgenciesMessage(1),
        many: accountUsedByAgenciesMessage,
        count: async (db, account) => (await countAgencies(db, account)).count,
        typeLock: async (db, account) =>
            (await countAgencies(db, account)).count > 0 ? ACCOUNT_AGENCY_TYPE : null,
        inactiveLock: async (db, account) =>
            (await countAgencies(db, account)).active > 0 ? ACCOUNT_AGENCY_ACTIVE : null,
    },
]
