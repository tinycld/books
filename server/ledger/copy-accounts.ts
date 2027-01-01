// The chart of a book for a new book, with set statements

import type { Tx } from 'ferrobase:server'
import type { Copier, Copy } from '../access/copy'

// Each statement names the index of the source: the planner can have old statistics (G215)

/**
 * The id of the copy of an account is the first 22 characters of the seed, and then the place of the account in the
 * chart of the source as 4 characters of the alphabet of an id. A later copier numbers the chart the same way.
 *
 * Raw SQL runs no rule and no hook, and writes no log entry for a row. That is safe: the caller is verified as an admin
 * of Books with the right to read the source, and each row is the copy of a row that was validated, in a book with no
 * account. The log gets one entry for the book. A write for each row is past the limits of one write (G199). The
 * statement also sets `name_key`, which has the id of the parent, and it keeps `full_name`, which names no id.
 */
const insertCopies = (db: Tx, from: string, to: string, seed: string) => db.sql`
    WITH ordered AS (
        SELECT "id", row_number() OVER (ORDER BY "id") AS n
        FROM "books_accounts" INDEXED BY "ix_books_accounts:book,detail_type" WHERE "book" = ${from}
    ),
    numbered AS MATERIALIZED (
        SELECT "id" AS source, substr(${seed}, 1, 22)
            || substr('0123456789ABCDEFGHJKMNPQRSTVWXYZ', ((n >> 15) & 31) + 1, 1)
            || substr('0123456789ABCDEFGHJKMNPQRSTVWXYZ', ((n >> 10) & 31) + 1, 1)
            || substr('0123456789ABCDEFGHJKMNPQRSTVWXYZ', ((n >> 5) & 31) + 1, 1)
            || substr('0123456789ABCDEFGHJKMNPQRSTVWXYZ', (n & 31) + 1, 1) AS id
        FROM ordered
    )
    INSERT INTO "books_accounts" (
        "id", "book", "parent", "name", "name_key", "full_name", "number", "type", "detail_type",
        "description", "inactive", "currency", "form_1099_box"
    )
    SELECT m.id, ${to}, p.id, a."name",
        CASE WHEN p.id IS NULL THEN a."name_key"
            ELSE p.id || substr(a."name_key", instr(a."name_key", ':')) END,
        a."full_name", a."number", a."type", a."detail_type", a."description", a."inactive", a."currency",
        a."form_1099_box"
    FROM numbered AS m
    CROSS JOIN "books_accounts" AS a ON a."id" = m.source
    LEFT JOIN numbered AS p ON p.source = a."parent"`

async function copy({ db, from, to, seeds, counts }: Copy) {
    await insertCopies(db, from, to, seeds.accounts)
    const [found] = await db.sql<{ count: number }>`
        SELECT count(*) AS "count" FROM "books_accounts" INDEXED BY "ix_books_accounts:book,detail_type"
        WHERE "book" = ${to}`
    counts.accounts = found?.count ?? 0
}

// A product names accounts, and so does a tax agency: the chart comes with each kind
export const accountsCopier: Copier = { kinds: ['accounts', 'products', 'tax_rates'], copy }
