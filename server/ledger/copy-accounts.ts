// The chart of a book for a new book, with set statements

import { newId, type Tx } from 'ferrobase:server'
import type { Copier, Copy } from '../access/copy'

// A statement gives at most 10,000 rows
const PAGE = 10_000

// Each statement names the index of the source: the planner can have old statistics (G215)

/**
 * The id of each row of the source, and the id of its copy: the first 22 characters of one new id, and then the place
 * of the row in the chart as 4 characters of the alphabet of an id. Both statements below make the same ids.
 */
const numberedRows = (db: Tx, from: string, seed: string, offset: number) =>
    db.sql<{ source: string; id: string }>`
        WITH ordered AS (
            SELECT "id", row_number() OVER (ORDER BY "id") AS n
            FROM "books_accounts" INDEXED BY "ix_books_accounts:book,detail_type" WHERE "book" = ${from}
        )
        SELECT "id" AS "source", substr(${seed}, 1, 22)
            || substr('0123456789ABCDEFGHJKMNPQRSTVWXYZ', ((n >> 15) & 31) + 1, 1)
            || substr('0123456789ABCDEFGHJKMNPQRSTVWXYZ', ((n >> 10) & 31) + 1, 1)
            || substr('0123456789ABCDEFGHJKMNPQRSTVWXYZ', ((n >> 5) & 31) + 1, 1)
            || substr('0123456789ABCDEFGHJKMNPQRSTVWXYZ', (n & 31) + 1, 1) AS "id"
        FROM ordered ORDER BY n LIMIT ${PAGE} OFFSET ${offset}`

/**
 * Raw SQL runs no rule and no hook, and writes no log entry for a row. That is safe: the caller is verified as an admin
 * of Books, and each row is the copy of a row that was validated, in a book with no account. The log gets one entry for
 * the book. A write for each row is past the limits of one write (G199). The statement also sets `name_key`, which has
 * the id of the parent, and it keeps `full_name`, which names no id.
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

async function copy({ db, from, to, ids, counts }: Copy) {
    const seed = newId()
    await insertCopies(db, from, to, seed)
    let copied = 0
    let page: { source: string; id: string }[]
    do {
        page = await numberedRows(db, from, seed, copied)
        for (const row of page) ids.set(row.source, row.id)
        copied += page.length
    } while (page.length === PAGE)
    counts.accounts = copied
}

export const accountsCopier: Copier = { kinds: ['accounts'], copy }
