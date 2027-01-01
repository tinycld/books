// The collections with a relation to a book. Each one is in exactly one of the two lists: its rows go with the book, or
// they block its delete. `server/lifecycle.test.ts` fails for a collection that is in neither. No hook is registered
// here, so that the test can read the lists

import type { Tx } from 'ferrobase:server'

type DeleteRows = (db: Tx, book: string) => Promise<unknown>

/**
 * The rows that each book can have from its start. One set statement deletes the rows of one collection. It gives no
 * row back: a statement gives at most 10,000 rows, and a book can have more. Raw SQL runs no hook and writes no log entry for a row. The cascade of the delete of the book would run
 * the hooks for each row, and a book with many rows is then past the 100 ms of the hooks of one collection. That is
 * safe here: the caller is verified as an admin of the books, each row goes with its book, no number of another record
 * comes from these rows, and the log gets one entry for the book
 */
export const ROWS_OF_A_BOOK = {
    // The derived rows of the ledger name an account, so they go before the chart
    account_balances: (db, book) =>
        db.sql`DELETE FROM "books_account_balances" WHERE "book" = ${book}`,
    account_totals: (db, book) => db.sql`DELETE FROM "books_account_totals" WHERE "book" = ${book}`,
    repair_runs: (db, book) => db.sql`DELETE FROM "books_repair_runs" WHERE "book" = ${book}`,
    // A chart of accounts alone is an empty book. A parent with a sub-account is not deleted, also by one statement
    // that deletes both, so the links go first
    accounts: async (db, book) => {
        await db.sql`UPDATE "books_accounts" SET "parent" = NULL WHERE "book" = ${book}`
        await db.sql`DELETE FROM "books_accounts" WHERE "book" = ${book}`
    },
    book_access: (db, book) => db.sql`DELETE FROM "books_book_access" WHERE "book" = ${book}`,
    book_members: (db, book) => db.sql`DELETE FROM "books_book_members" WHERE "book" = ${book}`,
    close_overrides: (db, book) =>
        db.sql`DELETE FROM "books_close_overrides" WHERE "book" = ${book}`,
    doc_sequences: (db, book) => db.sql`DELETE FROM "books_doc_sequences" WHERE "book" = ${book}`,
    settings: (db, book) => db.sql`DELETE FROM "books_settings" WHERE "book" = ${book}`,
} satisfies Record<string, DeleteRows>

/** Whether the book has a record of one kind, with one static `EXISTS`. */
type HasRecords = (db: Tx, book: string) => Promise<boolean>

// Each area adds its collections of records here, by the name of the collection
export const RECORDS_OF_A_BOOK: Readonly<Record<string, HasRecords>> = {
    journal_entries: async (db, book) => {
        const [found] = await db.sql<{ there: number }>`
            SELECT EXISTS (SELECT 1 FROM "books_journal_entries" WHERE "book" = ${book}) AS "there"`
        return found?.there !== 0
    },
    // The lines have no index on `book`, and a line is in the book of its entry
    journal_lines: async (db, book) => {
        const [found] = await db.sql<{ there: number }>`
            SELECT EXISTS (SELECT 1 FROM "books_journal_lines" WHERE "entry" IN
                (SELECT "id" FROM "books_journal_entries" WHERE "book" = ${book})) AS "there"`
        return found?.there !== 0
    },
    // Each collection of the masters has its own `EXISTS`: a name of a table is never from a variable. Contacts, bundle
    // items and the rates of groups have no index on `book`: they are small, and the delete of a book is rare
    customers: async (db, book) => {
        const [found] = await db.sql<{ there: number }>`
            SELECT EXISTS (SELECT 1 FROM "books_customers" WHERE "book" = ${book}) AS "there"`
        return found?.there !== 0
    },
    vendors: async (db, book) => {
        const [found] = await db.sql<{ there: number }>`
            SELECT EXISTS (SELECT 1 FROM "books_vendors" WHERE "book" = ${book}) AS "there"`
        return found?.there !== 0
    },
    party_contacts: async (db, book) => {
        const [found] = await db.sql<{ there: number }>`
            SELECT EXISTS (SELECT 1 FROM "books_party_contacts" WHERE "book" = ${book}) AS "there"`
        return found?.there !== 0
    },
    products: async (db, book) => {
        const [found] = await db.sql<{ there: number }>`
            SELECT EXISTS (SELECT 1 FROM "books_products" WHERE "book" = ${book}) AS "there"`
        return found?.there !== 0
    },
    bundle_items: async (db, book) => {
        const [found] = await db.sql<{ there: number }>`
            SELECT EXISTS (SELECT 1 FROM "books_bundle_items" WHERE "book" = ${book}) AS "there"`
        return found?.there !== 0
    },
    tax_agencies: async (db, book) => {
        const [found] = await db.sql<{ there: number }>`
            SELECT EXISTS (SELECT 1 FROM "books_tax_agencies" WHERE "book" = ${book}) AS "there"`
        return found?.there !== 0
    },
    tax_rates: async (db, book) => {
        const [found] = await db.sql<{ there: number }>`
            SELECT EXISTS (SELECT 1 FROM "books_tax_rates" WHERE "book" = ${book}) AS "there"`
        return found?.there !== 0
    },
    tax_rate_components: async (db, book) => {
        const [found] = await db.sql<{ there: number }>`
            SELECT EXISTS (SELECT 1 FROM "books_tax_rate_components" WHERE "book" = ${book}) AS "there"`
        return found?.there !== 0
    },
}
