// The set statements of the ledger. Each one names its index: the planner of SQLite has the statistics of the start of
// the server, and with old ones it can read each row of the table for each row of a join (G215)

import type { Tx } from 'ferrobase:server'

/**
 * `full_name` of each account of a book: the names from the top, with `:` between them. A loop of parents is not below
 * a top account, so the recursion ends. The `before` hook of an account refuses one.
 *
 * Raw SQL runs no rule and no hook, and writes no log entry. That is safe: `full_name` comes from `name` and `parent`,
 * which were validated and have their own entry, and no client writes it.
 */
export const setFullNames = (db: Tx, book: string) => db.sql`
    WITH RECURSIVE tree(id, full_name) AS (
        SELECT "id", "name" FROM "books_accounts" INDEXED BY "ix_books_accounts:book,detail_type"
        WHERE "book" = ${book} AND "parent" IS NULL
        UNION ALL
        SELECT c."id", tree.full_name || ':' || c."name"
        FROM tree CROSS JOIN "books_accounts" AS c INDEXED BY "ix_books_accounts:parent" ON c."parent" = tree.id
    )
    UPDATE "books_accounts" INDEXED BY "ix_books_accounts:book,detail_type" SET "full_name" = tree.full_name FROM tree
    WHERE "books_accounts"."book" = ${book} AND "books_accounts"."id" = tree.id
        AND "books_accounts"."full_name" IS NOT tree.full_name`

/** The levels of an account and of the accounts below it, at most `limit` + 1: 1 for an account with no sub-account. */
export async function levelsFrom(db: Tx, account: string, limit: number) {
    const [found] = await db.sql<{ levels: number }>`
        WITH RECURSIVE below(id, level) AS (
            SELECT ${account}, 1
            UNION ALL
            SELECT c."id", below.level + 1
            FROM below CROSS JOIN "books_accounts" AS c INDEXED BY "ix_books_accounts:parent" ON c."parent" = below.id
            WHERE below.level <= ${limit}
        )
        SELECT max(level) AS "levels" FROM below`
    return found?.levels ?? 1
}
