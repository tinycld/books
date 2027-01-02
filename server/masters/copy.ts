// The tax agencies, rates and groups, and the products and bundles of a book for a new book, with set statements.
//
// Raw SQL runs no rule and no hook, and writes no log entry for a row. That is safe: the caller is verified as an admin
// of Books with the right to read the source, and each row is the copy of a row that was validated, in a book with no
// such row. The log gets one entry for the book. A write for each row is past the limits of one write (G199).
//
// The chart is copied first, and its ids come from one seed, so a statement below can name the copy of an account.
// A copied record is found in the new book by its name or its code, which is one time in a book. No statement takes a
// customer, a vendor, the preferred vendor or a stock field. Each statement names the indexes it reads (G215)

import { newId, type Tx } from 'ferrobase:server'
import type { Copier, Copy } from '../access/copy'

async function copyAgencies(db: Tx, { from, to, seeds }: Copy) {
    const seed = newId()
    await db.sql`
        WITH accounts AS MATERIALIZED (
            SELECT "id" AS source, substr(${seeds.accounts}, 1, 22)
                || substr('0123456789ABCDEFGHJKMNPQRSTVWXYZ', ((n >> 15) & 31) + 1, 1)
                || substr('0123456789ABCDEFGHJKMNPQRSTVWXYZ', ((n >> 10) & 31) + 1, 1)
                || substr('0123456789ABCDEFGHJKMNPQRSTVWXYZ', ((n >> 5) & 31) + 1, 1)
                || substr('0123456789ABCDEFGHJKMNPQRSTVWXYZ', (n & 31) + 1, 1) AS id
            FROM (
                SELECT "id", row_number() OVER (ORDER BY "id") AS n
                FROM "books_accounts" INDEXED BY "ix_books_accounts:book,detail_type" WHERE "book" = ${from}
            )
        ),
        numbered AS (
            SELECT "id" AS source, row_number() OVER (ORDER BY "id") AS n
            FROM "books_tax_agencies" INDEXED BY "ix_books_tax_agencies:book,name_key" WHERE "book" = ${from}
        )
        INSERT INTO "books_tax_agencies" ("id", "book", "name", "account", "inactive", "name_key")
        SELECT substr(${seed}, 1, 22)
                || substr('0123456789ABCDEFGHJKMNPQRSTVWXYZ', ((m.n >> 15) & 31) + 1, 1)
                || substr('0123456789ABCDEFGHJKMNPQRSTVWXYZ', ((m.n >> 10) & 31) + 1, 1)
                || substr('0123456789ABCDEFGHJKMNPQRSTVWXYZ', ((m.n >> 5) & 31) + 1, 1)
                || substr('0123456789ABCDEFGHJKMNPQRSTVWXYZ', (m.n & 31) + 1, 1),
            ${to}, a."name",
            -- A source account that is not in the source book gives null, which the database refuses
            c.id, a."inactive", a."name_key"
        FROM numbered AS m
        CROSS JOIN "books_tax_agencies" AS a ON a."id" = m.source
        LEFT JOIN accounts AS c ON c.source = a."account"`
}

async function copyRates(db: Tx, { from, to, counts }: Copy) {
    const seed = newId()
    await db.sql`
        WITH numbered AS (
            SELECT "id" AS source, row_number() OVER (ORDER BY "id") AS n
            FROM "books_tax_rates" INDEXED BY "ix_books_tax_rates:book,name_key" WHERE "book" = ${from}
        )
        INSERT INTO "books_tax_rates" (
            "id", "book", "type", "name", "rate_ppm", "agency", "is_default", "inactive", "name_key", "default_key"
        )
        SELECT substr(${seed}, 1, 22)
                || substr('0123456789ABCDEFGHJKMNPQRSTVWXYZ', ((m.n >> 15) & 31) + 1, 1)
                || substr('0123456789ABCDEFGHJKMNPQRSTVWXYZ', ((m.n >> 10) & 31) + 1, 1)
                || substr('0123456789ABCDEFGHJKMNPQRSTVWXYZ', ((m.n >> 5) & 31) + 1, 1)
                || substr('0123456789ABCDEFGHJKMNPQRSTVWXYZ', (m.n & 31) + 1, 1),
            ${to}, r."type", r."name", r."rate_ppm",
            (
                SELECT n."id" FROM "books_tax_agencies" AS n INDEXED BY "ix_books_tax_agencies:book,name_key"
                WHERE n."book" = ${to} AND n."name_key" = g."name_key"
            ),
            r."is_default", r."inactive", r."name_key",
            CASE WHEN r."default_key" IS NOT NULL THEN ${to} END
        FROM numbered AS m
        CROSS JOIN "books_tax_rates" AS r ON r."id" = m.source
        LEFT JOIN "books_tax_agencies" AS g ON g."id" = r."agency"`
    await db.sql`
        WITH numbered AS (
            SELECT "id" AS source, row_number() OVER (ORDER BY "id") AS n
            FROM "books_tax_rate_components" INDEXED BY "ix_books_tax_rate_components:book" WHERE "book" = ${from}
        )
        INSERT INTO "books_tax_rate_components" ("id", "book", "parent", "rate", "position")
        SELECT substr(${seed}, 1, 21) || 'C'
                || substr('0123456789ABCDEFGHJKMNPQRSTVWXYZ', ((m.n >> 15) & 31) + 1, 1)
                || substr('0123456789ABCDEFGHJKMNPQRSTVWXYZ', ((m.n >> 10) & 31) + 1, 1)
                || substr('0123456789ABCDEFGHJKMNPQRSTVWXYZ', ((m.n >> 5) & 31) + 1, 1)
                || substr('0123456789ABCDEFGHJKMNPQRSTVWXYZ', (m.n & 31) + 1, 1),
            ${to},
            (
                SELECT n."id" FROM "books_tax_rates" AS n INDEXED BY "ix_books_tax_rates:book,name_key"
                WHERE n."book" = ${to} AND n."name_key" = p."name_key"
            ),
            (
                SELECT n."id" FROM "books_tax_rates" AS n INDEXED BY "ix_books_tax_rates:book,name_key"
                WHERE n."book" = ${to} AND n."name_key" = r."name_key"
            ),
            c."position"
        FROM numbered AS m
        CROSS JOIN "books_tax_rate_components" AS c ON c."id" = m.source
        LEFT JOIN "books_tax_rates" AS p ON p."id" = c."parent"
        LEFT JOIN "books_tax_rates" AS r ON r."id" = c."rate"`
    const [found] = await db.sql<{ count: number }>`
        SELECT count(*) AS "count" FROM "books_tax_rates" INDEXED BY "ix_books_tax_rates:book,name_key"
        WHERE "book" = ${to}`
    counts.tax_rates = found?.count ?? 0
}

// The sort key of a product ends with its id. The currency is that of the new book
async function copyProducts(db: Tx, { from, to, seeds, counts }: Copy) {
    const seed = newId()
    await db.sql`
        WITH accounts AS MATERIALIZED (
            SELECT "id" AS source, substr(${seeds.accounts}, 1, 22)
                || substr('0123456789ABCDEFGHJKMNPQRSTVWXYZ', ((n >> 15) & 31) + 1, 1)
                || substr('0123456789ABCDEFGHJKMNPQRSTVWXYZ', ((n >> 10) & 31) + 1, 1)
                || substr('0123456789ABCDEFGHJKMNPQRSTVWXYZ', ((n >> 5) & 31) + 1, 1)
                || substr('0123456789ABCDEFGHJKMNPQRSTVWXYZ', (n & 31) + 1, 1) AS id
            FROM (
                SELECT "id", row_number() OVER (ORDER BY "id") AS n
                FROM "books_accounts" INDEXED BY "ix_books_accounts:book,detail_type" WHERE "book" = ${from}
            )
        ),
        numbered AS (
            SELECT "id" AS source, row_number() OVER (ORDER BY "id") AS n
            FROM "books_products" INDEXED BY "ix_books_products:book,code" WHERE "book" = ${from}
        ),
        copies AS (
            SELECT source, substr(${seed}, 1, 22)
                || substr('0123456789ABCDEFGHJKMNPQRSTVWXYZ', ((n >> 15) & 31) + 1, 1)
                || substr('0123456789ABCDEFGHJKMNPQRSTVWXYZ', ((n >> 10) & 31) + 1, 1)
                || substr('0123456789ABCDEFGHJKMNPQRSTVWXYZ', ((n >> 5) & 31) + 1, 1)
                || substr('0123456789ABCDEFGHJKMNPQRSTVWXYZ', (n & 31) + 1, 1) AS id
            FROM numbered
        )
        INSERT INTO "books_products" (
            "id", "book", "type", "name", "code", "vendor_part_no", "sales_description", "price", "income_account",
            "taxable", "purchases", "purchase_description", "cost", "expense_account", "inactive", "currency", "form",
            "fields", "name_key", "sort_key", "low_stock"
        )
        SELECT m.id, ${to}, s."type", s."name", s."code", s."vendor_part_no", s."sales_description", s."price",
            i.id, s."taxable", s."purchases", s."purchase_description", s."cost", e.id, s."inactive",
            (
                SELECT "currency" FROM "books_settings" INDEXED BY "ix_books_settings:book" WHERE "book" = ${to}
            ),
            s."form", s."fields", s."name_key",
            substr(s."sort_key", 1, length(s."sort_key") - length(s."id")) || m.id, 0
        FROM copies AS m
        CROSS JOIN "books_products" AS s ON s."id" = m.source
        LEFT JOIN accounts AS i ON i.source = s."income_account"
        LEFT JOIN accounts AS e ON e.source = s."expense_account"`
    await db.sql`
        WITH numbered AS (
            -- The rows have no index of their book, so the read starts from the products of the source
            SELECT w."id" AS source, row_number() OVER (ORDER BY w."id") AS n
            FROM "books_products" AS h INDEXED BY "ix_books_products:book,code"
            CROSS JOIN "books_bundle_items" AS w INDEXED BY "ix_books_bundle_items:bundle,position"
            ON w."bundle" = h."id"
            WHERE h."book" = ${from}
        )
        INSERT INTO "books_bundle_items" ("id", "book", "bundle", "product", "quantity", "position")
        SELECT substr(${seed}, 1, 21) || 'C'
                || substr('0123456789ABCDEFGHJKMNPQRSTVWXYZ', ((m.n >> 15) & 31) + 1, 1)
                || substr('0123456789ABCDEFGHJKMNPQRSTVWXYZ', ((m.n >> 10) & 31) + 1, 1)
                || substr('0123456789ABCDEFGHJKMNPQRSTVWXYZ', ((m.n >> 5) & 31) + 1, 1)
                || substr('0123456789ABCDEFGHJKMNPQRSTVWXYZ', (m.n & 31) + 1, 1),
            ${to},
            (
                SELECT n."id" FROM "books_products" AS n INDEXED BY "ix_books_products:book,code"
                WHERE n."book" = ${to} AND n."code" = b."code"
            ),
            (
                SELECT n."id" FROM "books_products" AS n INDEXED BY "ix_books_products:book,code"
                WHERE n."book" = ${to} AND n."code" = p."code"
            ),
            r."quantity", r."position"
        FROM numbered AS m
        CROSS JOIN "books_bundle_items" AS r ON r."id" = m.source
        LEFT JOIN "books_products" AS b ON b."id" = r."bundle"
        LEFT JOIN "books_products" AS p ON p."id" = r."product"`
    const [found] = await db.sql<{ count: number }>`
        SELECT count(*) AS "count" FROM "books_products" INDEXED BY "ix_books_products:book,code"
        WHERE "book" = ${to}`
    counts.products = found?.count ?? 0
    // Only damaged data: the copy of such a product has no account, and the log says how many
    const [lost] = await db.sql<{ count: number }>`
        SELECT count(*) AS "count"
        FROM "books_products" AS s INDEXED BY "ix_books_products:book,code"
        LEFT JOIN "books_accounts" AS i ON i."id" = s."income_account"
        LEFT JOIN "books_accounts" AS e ON e."id" = s."expense_account"
        WHERE s."book" = ${from}
            AND ((s."income_account" IS NOT NULL AND i."book" IS NOT ${from})
                OR (s."expense_account" IS NOT NULL AND e."book" IS NOT ${from}))`
    if (lost?.count) counts.products_without_account = lost.count
}

export const taxCopier: Copier = {
    kinds: ['tax_rates'],
    copy: async run => {
        await copyAgencies(run.db, run)
        await copyRates(run.db, run)
    },
}

export const productsCopier: Copier = {
    kinds: ['products'],
    copy: run => copyProducts(run.db, run),
}
