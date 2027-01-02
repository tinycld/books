// The set statements of the ledger. Each one names its index: the planner of SQLite has the statistics of the start of
// the server, and with old ones it can read each row of the table for each row of a join (G215). Also the id of an
// account: its index is the one that SQLite makes for a primary key, `sqlite_autoindex_books_accounts_1`.
// `ledger-plans.test.ts` holds the plan of each statement

import type { Tx } from 'ferrobase:server'
import { MAX_LINE_AMOUNT, MAX_TOTAL } from '@tinycld/books/shared/money'
import {
    type BalanceDrift,
    type EntryDrift,
    LISTED,
    type LineDrift,
    type TotalDrift,
} from '@tinycld/books/shared/repair-report'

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

/** A day, with its month and the first day of that month. */
interface Bound {
    month: string
    first: string
    date: string
}

/**
 * Debits less credits of the posted lines of an account before the day `from`, and up to the day `to` with its lines:
 * the month rows before the month, and the lines of the month. One statement, so both are of one view of the data.
 *
 * Raw SQL reads past the rules: the caller checks the access to the book first. No sum passes 2^53: a CHECK holds the
 * totals of each account below it, and the month sums are parts of those totals. The answer is text, as a number of
 * JavaScript is wrong above that.
 */
export async function registerSums(db: Tx, account: string, from: Bound, to: Bound) {
    const [found] = await db.sql<{ opening: string; ending: string }>`
        SELECT
            CAST((
                SELECT coalesce(sum("debit_total" - "credit_total"), 0)
                FROM "books_account_balances" INDEXED BY "ix_books_account_balances:account,period"
                WHERE "account" = ${account} AND "period" < ${from.month}
            ) + (
                SELECT coalesce(sum("debit" - "credit"), 0)
                FROM "books_journal_lines" INDEXED BY "ix_books_journal_lines:account,posted,date"
                WHERE "account" = ${account} AND "posted" = 1 AND "date" >= ${from.first} AND "date" < ${from.date}
            ) AS TEXT) AS "opening",
            CAST((
                SELECT coalesce(sum("debit_total" - "credit_total"), 0)
                FROM "books_account_balances" INDEXED BY "ix_books_account_balances:account,period"
                WHERE "account" = ${account} AND "period" < ${to.month}
            ) + (
                SELECT coalesce(sum("debit" - "credit"), 0)
                FROM "books_journal_lines" INDEXED BY "ix_books_journal_lines:account,posted,date"
                WHERE "account" = ${account} AND "posted" = 1 AND "date" >= ${to.first} AND "date" <= ${to.date}
            ) AS TEXT) AS "ending"`
    return found ?? { opening: '0', ending: '0' }
}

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

/**
 * The number of lines of a draft and the sum of their debits, held at MAX_TOTAL. It reads only. `total` adds as a float,
 * which cannot overflow as `sum` can: it is exact up to MAX_TOTAL, and above it the limit is the result. A record
 * aggregate gives an error for such a sum, and a draft can be above the limit while a person edits it.
 */
export async function draftSum(db: Tx, entry: string) {
    const [row] = await db.sql<{ count: number; total: number }>`
        SELECT count(*) AS "count",
               CAST(min(total("debit"), ${MAX_TOTAL}) AS INTEGER) AS "total"
        FROM "books_journal_lines" INDEXED BY "ix_books_journal_lines:entry,position"
        WHERE "entry" = ${entry}`
    return { count: row?.count ?? 0, total: row?.total ?? 0 }
}

// The statements of a post. A draft has at most 1,000 lines of at most 10^15, so no sum of its lines passes 64 bits. A
// sum comes back as text and each comparison with MAX_TOTAL is in SQL: a number of JavaScript is wrong above 2^53

export interface LineSums {
    lines: number
    debits: string
    credits: string
    balanced: number
    tooLarge: number
    bad: number
    touchesProfitAndLoss: number
}

interface Checked {
    entry: string
    book: string
    currency: string
    allowInactive: boolean
}

/** What a post asks of all lines of an entry at one time. It reads only. */
export async function lineSums(db: Tx, { entry, book, currency, allowInactive }: Checked) {
    const [row] = await db.sql<LineSums>`
        SELECT count(*) AS "lines",
               CAST(coalesce(sum(l."debit"), 0) AS TEXT) AS "debits",
               CAST(coalesce(sum(l."credit"), 0) AS TEXT) AS "credits",
               coalesce(sum(l."debit"), 0) = coalesce(sum(l."credit"), 0) AS "balanced",
               coalesce(sum(l."debit"), 0) > ${MAX_TOTAL} AS "tooLarge",
               coalesce(sum(
                   l."debit" < 0 OR l."credit" < 0
                   OR (l."debit" > 0 AND l."credit" > 0)
                   OR (l."debit" = 0 AND l."credit" = 0)
                   OR l."debit" > ${MAX_LINE_AMOUNT} OR l."credit" > ${MAX_LINE_AMOUNT}
                   OR l."book" <> ${book}
                   OR a."id" IS NULL OR a."book" <> ${book}
                   OR (a."inactive" = 1 AND ${allowInactive ? 1 : 0} = 0)
                   OR coalesce(a."currency", '') <> ${currency}), 0) AS "bad",
               coalesce(max(a."type" IN ('income', 'other_income', 'cost_of_goods_sold', 'expense', 'other_expense')), 0)
                   AS "touchesProfitAndLoss"
        FROM "books_journal_lines" AS l INDEXED BY "ix_books_journal_lines:entry,position"
        LEFT JOIN "books_accounts" AS a INDEXED BY "sqlite_autoindex_books_accounts_1" ON a."id" = l."account"
        WHERE l."entry" = ${entry}`
    if (row === undefined) throw new Error('books got no sums of the lines')
    return row
}

export type LineKind =
    | 'negative'
    | 'both'
    | 'empty'
    | 'large'
    | 'other_book'
    | 'no_account'
    | 'inactive'
    | 'currency'

/** The first line that a post refuses, in the order of the lines. `n` counts from 1. It reads only. */
export async function firstBadLine(db: Tx, { entry, book, currency, allowInactive }: Checked) {
    const [row] = await db.sql<{ n: number; kind: LineKind; name: string | null }>`
        SELECT n AS "n", kind AS "kind", name AS "name" FROM (
            SELECT row_number() OVER (ORDER BY l."position", l."id") AS n,
                   a."name" AS name,
                   CASE
                       WHEN l."debit" < 0 OR l."credit" < 0 THEN 'negative'
                       WHEN l."debit" > 0 AND l."credit" > 0 THEN 'both'
                       WHEN l."debit" = 0 AND l."credit" = 0 THEN 'empty'
                       WHEN l."debit" > ${MAX_LINE_AMOUNT} OR l."credit" > ${MAX_LINE_AMOUNT} THEN 'large'
                       WHEN l."book" <> ${book} THEN 'other_book'
                       WHEN a."id" IS NULL OR a."book" <> ${book} THEN 'no_account'
                       WHEN a."inactive" = 1 AND ${allowInactive ? 1 : 0} = 0 THEN 'inactive'
                       WHEN coalesce(a."currency", '') <> ${currency} THEN 'currency'
                   END AS kind
            FROM "books_journal_lines" AS l INDEXED BY "ix_books_journal_lines:entry,position"
            LEFT JOIN "books_accounts" AS a INDEXED BY "sqlite_autoindex_books_accounts_1" ON a."id" = l."account"
            WHERE l."entry" = ${entry})
        WHERE kind IS NOT NULL
        ORDER BY n
        LIMIT 1`
    return row
}

/**
 * The opening entry that holds the key of a book, or nothing: at most one entry that is not void has it. It reads one
 * row of the unique index, and no entry of the book.
 */
export async function openingOf(db: Tx, book: string) {
    const [row] = await db.sql<{ id: string; doc_type: string; number: string | null }>`
        SELECT "id" AS "id", "doc_type" AS "doc_type", "number" AS "number"
        FROM "books_journal_entries" INDEXED BY "ix_books_journal_entries:opening_key"
        WHERE "opening_key" = ${book}`
    return row
}

/**
 * The customers and vendors of the two lists of ids, each a JSON list in one bound value: one statement for a write of
 * any number of lines. It reads past the rules, as a hook does: it says from which book each party is.
 */
export const partiesById = (db: Tx, ids: { customers: string; vendors: string }) => db.sql<{
    party: 'customer' | 'vendor'
    id: string
    book: string
    name: string
    inactive: number
}>`
    SELECT 'customer' AS "party", "id" AS "id", "book" AS "book", "display_name" AS "name", "inactive" AS "inactive"
    FROM "books_customers" INDEXED BY "sqlite_autoindex_books_customers_1"
    WHERE "id" IN (SELECT "value" FROM json_each(${ids.customers}))
    UNION ALL
    SELECT 'vendor', "id", "book", "display_name", "inactive"
    FROM "books_vendors" INDEXED BY "sqlite_autoindex_books_vendors_1"
    WHERE "id" IN (SELECT "value" FROM json_each(${ids.vendors}))`

/** The parties that the lines of some entries name. It reads only. */
export const partiesOfEntries = (db: Tx, entries: string) => db.sql<{
    entry: string
    customer: string | null
    vendor: string | null
}>`
    SELECT DISTINCT "entry" AS "entry", "customer" AS "customer", "vendor" AS "vendor"
    FROM "books_journal_lines" INDEXED BY "ix_books_journal_lines:entry,position"
    WHERE "entry" IN (SELECT "value" FROM json_each(${entries}))`

/** Whether a line, of a draft too, names the customer. It reads only. */
export async function isCustomerOnLines(db: Tx, id: string) {
    const found = await db.sql`
        SELECT 1 AS "used" FROM "books_journal_lines" INDEXED BY "ix_books_journal_lines:customer"
        WHERE "customer" = ${id} LIMIT 1`
    return found.length > 0
}

/** As `isCustomerOnLines`, for a vendor. */
export async function isVendorOnLines(db: Tx, id: string) {
    const found = await db.sql`
        SELECT 1 AS "used" FROM "books_journal_lines" INDEXED BY "ix_books_journal_lines:vendor"
        WHERE "vendor" = ${id} LIMIT 1`
    return found.length > 0
}

/** The first line that an opening entry cannot hold: one line for each account of the balance sheet. It reads only. */
export async function firstBadOpeningLine(db: Tx, entry: string) {
    const [row] = await db.sql<{
        n: number
        kind: 'repeated' | 'profit_and_loss' | 'party'
        name: string
    }>`
        SELECT n AS "n", kind AS "kind", name AS "name" FROM (
            SELECT row_number() OVER (ORDER BY l."position", l."id") AS n,
                   a."name" AS name,
                   CASE
                       WHEN row_number() OVER (PARTITION BY l."account" ORDER BY l."position", l."id") > 1
                           THEN 'repeated'
                       WHEN a."type" IN ('income', 'other_income', 'cost_of_goods_sold', 'expense', 'other_expense')
                           THEN 'profit_and_loss'
                       WHEN l."customer" IS NOT NULL OR l."vendor" IS NOT NULL THEN 'party'
                   END AS kind
            FROM "books_journal_lines" AS l INDEXED BY "ix_books_journal_lines:entry,position"
            CROSS JOIN "books_accounts" AS a INDEXED BY "sqlite_autoindex_books_accounts_1" ON a."id" = l."account"
            WHERE l."entry" = ${entry})
        WHERE kind IS NOT NULL
        ORDER BY n
        LIMIT 1`
    return row
}

/** The first 3 lines of an entry with their accounts: a transfer has 2. It reads only. */
export const transferLines = (db: Tx, entry: string) => db.sql<{
    debit: number
    credit: number
    account: string
    name: string
    type: string
}>`
    SELECT l."debit" AS "debit", l."credit" AS "credit", l."account" AS "account",
           a."name" AS "name", a."type" AS "type"
    FROM "books_journal_lines" AS l INDEXED BY "ix_books_journal_lines:entry,position"
    CROSS JOIN "books_accounts" AS a INDEXED BY "sqlite_autoindex_books_accounts_1" ON a."id" = l."account"
    WHERE l."entry" = ${entry}
    ORDER BY l."position", l."id"
    LIMIT 3`

/**
 * The stamp of the lines of an entry that is posted now.
 *
 * Raw SQL runs no rule, validation or hook of a line, and writes no log entry. That is safe: `lineSums` proved the
 * lines in this transaction, the values come from the validated entry, no client writes these fields, and the entry
 * has its own entry of the log.
 */
export const stampLines = (
    db: Tx,
    entry: string,
    stamp: { day: string; currency: string; cardPayment: boolean; docType: string }
) => db.sql`
    UPDATE "books_journal_lines" INDEXED BY "ix_books_journal_lines:entry,position"
    SET "posted" = 1, "date" = ${stamp.day}, "currency" = ${stamp.currency},
        "card_payment" = ${stamp.cardPayment ? 1 : 0}, "doc_type" = ${stamp.docType}
    WHERE "entry" = ${entry}`

interface Month {
    entry: string
    period: string
}

/**
 * The first account, in the order of the lines, whose month row or total would pass MAX_TOTAL with the lines of this
 * entry. It reads only, before the two statements that add: the `CHECK` of each column would stop them with an error
 * that no person can read.
 */
export async function firstOverflow(db: Tx, { entry, period }: Month) {
    const [row] = await db.sql<{ name: string }>`
        SELECT a."name" AS "name"
        FROM (
            SELECT l."account" AS account, sum(l."debit") AS debit, sum(l."credit") AS credit,
                   min(l."position") AS position
            FROM "books_journal_lines" AS l INDEXED BY "ix_books_journal_lines:entry,position"
            WHERE l."entry" = ${entry}
            GROUP BY l."account") AS s
        CROSS JOIN "books_accounts" AS a INDEXED BY "sqlite_autoindex_books_accounts_1" ON a."id" = s.account
        LEFT JOIN "books_account_balances" AS b INDEXED BY "ix_books_account_balances:account,period"
            ON b."account" = s.account AND b."period" = ${period}
        LEFT JOIN "books_account_totals" AS t INDEXED BY "ix_books_account_totals:account"
            ON t."account" = s.account
        WHERE coalesce(b."debit_total", 0) > ${MAX_TOTAL} - s.debit
            OR coalesce(b."credit_total", 0) > ${MAX_TOTAL} - s.credit
            OR coalesce(t."debit_total", 0) > ${MAX_TOTAL} - s.debit
            OR coalesce(t."credit_total", 0) > ${MAX_TOTAL} - s.credit
        ORDER BY s.position, s.account
        LIMIT 1`
    return row
}

// The ids of the new rows: 22 characters of `idPrefix` and 4 for the number of the row, in the alphabet of a ULID. No
// SQL function makes an id, and no SQL text is made from a variable, so each statement holds the lines in full

interface MonthRows extends Month {
    book: string
    monthStart: string
    currency: string
    prefix: string
}

/**
 * Adds the lines of a posted entry to the month row of each of their accounts.
 *
 * Raw SQL runs no rule, validation or hook, and writes no log entry. That is safe: the collection has no rule for a
 * write, each value is a sum of lines that were proved in this transaction, and `firstOverflow` held the limit.
 */
export const addToMonths = (db: Tx, rows: MonthRows) => db.sql`
    INSERT INTO "books_account_balances"
        ("id", "book", "account", "period", "month_start", "debit_total", "credit_total", "currency")
    SELECT substr(${rows.prefix}, 1, 22)
        || substr('0123456789ABCDEFGHJKMNPQRSTVWXYZ', 1 + ((n >> 15) & 31), 1)
        || substr('0123456789ABCDEFGHJKMNPQRSTVWXYZ', 1 + ((n >> 10) & 31), 1)
        || substr('0123456789ABCDEFGHJKMNPQRSTVWXYZ', 1 + ((n >> 5) & 31), 1)
        || substr('0123456789ABCDEFGHJKMNPQRSTVWXYZ', 1 + (n & 31), 1),
        ${rows.book}, account, ${rows.period}, ${rows.monthStart}, debit, credit, ${rows.currency}
    FROM (
        SELECT l."account" AS account, sum(l."debit") AS debit, sum(l."credit") AS credit,
               row_number() OVER (ORDER BY l."account") AS n
        FROM "books_journal_lines" AS l INDEXED BY "ix_books_journal_lines:entry,position"
        WHERE l."entry" = ${rows.entry}
        GROUP BY l."account")
    WHERE true
    ON CONFLICT ("account", "period") DO UPDATE SET
        "debit_total" = "debit_total" + excluded."debit_total",
        "credit_total" = "credit_total" + excluded."credit_total"`

/**
 * Adds the lines of a posted entry to the total of each of their accounts. The reason that it is safe is the one of
 * `addToMonths`.
 */
export const addToTotals = (
    db: Tx,
    rows: { entry: string; book: string; currency: string; prefix: string }
) => db.sql`
    INSERT INTO "books_account_totals"
        ("id", "book", "account", "debit_total", "credit_total", "currency")
    SELECT substr(${rows.prefix}, 1, 22)
        || substr('0123456789ABCDEFGHJKMNPQRSTVWXYZ', 1 + ((n >> 15) & 31), 1)
        || substr('0123456789ABCDEFGHJKMNPQRSTVWXYZ', 1 + ((n >> 10) & 31), 1)
        || substr('0123456789ABCDEFGHJKMNPQRSTVWXYZ', 1 + ((n >> 5) & 31), 1)
        || substr('0123456789ABCDEFGHJKMNPQRSTVWXYZ', 1 + (n & 31), 1),
        ${rows.book}, account, debit, credit, ${rows.currency}
    FROM (
        SELECT l."account" AS account, sum(l."debit") AS debit, sum(l."credit") AS credit,
               row_number() OVER (ORDER BY l."account") AS n
        FROM "books_journal_lines" AS l INDEXED BY "ix_books_journal_lines:entry,position"
        WHERE l."entry" = ${rows.entry}
        GROUP BY l."account")
    WHERE true
    ON CONFLICT ("account") DO UPDATE SET
        "debit_total" = "debit_total" + excluded."debit_total",
        "credit_total" = "credit_total" + excluded."credit_total"`

// The statements of a void and of a reversal

/** The posted reversal of an entry, also the reversal of its void, or nothing. It reads only. */
export async function reversalOf(db: Tx, entry: string) {
    const [row] = await db.sql<{ id: string; number: string }>`
        SELECT "id" AS "id", "number" AS "number"
        FROM "books_journal_entries" INDEXED BY "ix_books_journal_entries:reversal_key"
        WHERE "reversal_key" = ${entry}
        LIMIT 1`
    return row
}

/** The posted reversal that the void of an entry wrote in its book, or nothing. It reads only. */
export async function voidReversalOf(db: Tx, { entry, book }: { entry: string; book: string }) {
    const [row] = await db.sql<{ id: string; number: string }>`
        SELECT "id" AS "id", "number" AS "number"
        FROM "books_journal_entries" INDEXED BY "ix_books_journal_entries:reverses"
        WHERE "reverses" = ${entry} AND "origin" = 'void_reversal' AND "status" = 'posted' AND "book" = ${book}
        LIMIT 1`
    return row
}

/**
 * Whether the lines of a reversal are not the mirror of the lines of its source: for each account and party the same
 * number of lines, and the debits of the one are the credits of the other. It reads only. A draft and a posted entry
 * have at most 1,000 lines of at most 10^15, so no sum passes 64 bits.
 */
export async function unmirrored(
    db: Tx,
    { source, reversal }: { source: string; reversal: string }
) {
    const found = await db.sql`
        SELECT 1 AS "off"
        FROM (
            SELECT l."account" AS account, l."customer" AS customer, l."vendor" AS vendor,
                   1 AS n, l."debit" AS debit, l."credit" AS credit
            FROM "books_journal_lines" AS l INDEXED BY "ix_books_journal_lines:entry,position"
            WHERE l."entry" = ${source}
            UNION ALL
            SELECT l."account", l."customer", l."vendor", -1, -l."credit", -l."debit"
            FROM "books_journal_lines" AS l INDEXED BY "ix_books_journal_lines:entry,position"
            WHERE l."entry" = ${reversal})
        GROUP BY account, customer, vendor
        HAVING sum(n) <> 0 OR sum(debit) <> 0 OR sum(credit) <> 0
        LIMIT 1`
    return found.length > 0
}

/**
 * Writes the lines of a posted reversal: those of the source with the sides changed. Each copy names the first line of
 * its chain of reversals.
 *
 * Raw SQL runs no rule, validation or hook of a line, and writes no log entry. That is safe: the source lines were
 * validated at their post, each copy takes the book of its source, and the reversal has its own entry of the log.
 */
export const mirrorLines = (
    db: Tx,
    mirror: { source: string; reversal: string; day: string; prefix: string }
) => db.sql`
    INSERT INTO "books_journal_lines"
        ("id", "book", "entry", "account", "debit", "credit", "memo", "position", "posted", "date", "currency",
         "card_payment", "doc_type", "reverses_line", "customer", "vendor")
    SELECT substr(${mirror.prefix}, 1, 22)
        || substr('0123456789ABCDEFGHJKMNPQRSTVWXYZ', 1 + ((n >> 15) & 31), 1)
        || substr('0123456789ABCDEFGHJKMNPQRSTVWXYZ', 1 + ((n >> 10) & 31), 1)
        || substr('0123456789ABCDEFGHJKMNPQRSTVWXYZ', 1 + ((n >> 5) & 31), 1)
        || substr('0123456789ABCDEFGHJKMNPQRSTVWXYZ', 1 + (n & 31), 1),
        book, ${mirror.reversal}, account, credit, debit, memo, position, 1, ${mirror.day}, currency,
        card_payment, doc_type, root, customer, vendor
    FROM (
        SELECT l."book" AS book, l."account" AS account, l."debit" AS debit, l."credit" AS credit,
               l."memo" AS memo, l."position" AS position, l."currency" AS currency,
               l."card_payment" AS card_payment, l."doc_type" AS doc_type,
               coalesce(l."reverses_line", l."id") AS root, l."customer" AS customer, l."vendor" AS vendor,
               row_number() OVER (ORDER BY l."position", l."id") AS n
        FROM "books_journal_lines" AS l INDEXED BY "ix_books_journal_lines:entry,position"
        WHERE l."entry" = ${mirror.source})`

// The statements of the check and the rebuild of the balances. A month is `YYYY-MM`, and its days are the texts from
// `-01` to `-31`: no day of the next month is needed, so each year that a day can have works. A list has at most
// `LISTED` rows, and `count` of each row is the number of all

const daysOf = (period: string) => ({ from: `${period}-01`, to: `${period}-31` })

/**
 * The first month after `after` (`''` for the first) that has a month row, an entry or a posted line of the book, or
 * nothing. A line can have the date of a month with no entry, so each account is asked for its next line. It reads only.
 */
export async function nextMonth(db: Tx, book: string, after: string) {
    const past = after === '' ? '' : daysOf(after).to
    const [row] = await db.sql<{ period: string | null }>`
        SELECT min(m) AS "period" FROM (
            SELECT min((
                SELECT min(b."period") FROM "books_account_balances" AS b
                    INDEXED BY "ix_books_account_balances:account,period"
                WHERE b."account" = a."id" AND b."period" > ${after})) AS m
            FROM "books_accounts" AS a INDEXED BY "ix_books_accounts:book,detail_type"
            WHERE a."book" = ${book}
            UNION ALL
            SELECT substr(min("date"), 1, 7)
            FROM "books_journal_entries" INDEXED BY "ix_books_journal_entries:book,date"
            WHERE "book" = ${book} AND "date" > ${past}
            UNION ALL
            SELECT substr(min((
                SELECT min(l."date") FROM "books_journal_lines" AS l INDEXED BY "ix_books_journal_lines:account,date"
                WHERE l."account" = a."id" AND l."date" > ${past})), 1, 7)
            FROM "books_accounts" AS a INDEXED BY "ix_books_accounts:book,detail_type"
            WHERE a."book" = ${book})`
    return row?.period ?? null
}

type Counted<T> = T & { count: number }

/** The month rows of one month that are not the sums of its posted lines. It reads only. */
export const monthDrifts = (db: Tx, book: string, period: string) => {
    const { from, to } = daysOf(period)
    return db.sql<Counted<BalanceDrift>>`
        WITH g AS (
            SELECT l."account" AS account, sum(l."debit") AS debit, sum(l."credit") AS credit
            FROM "books_accounts" AS a INDEXED BY "ix_books_accounts:book,detail_type"
            CROSS JOIN "books_journal_lines" AS l INDEXED BY "ix_books_journal_lines:account,date"
                ON l."account" = a."id" AND l."date" >= ${from} AND l."date" <= ${to} AND l."posted" = 1
            WHERE a."book" = ${book}
            GROUP BY l."account"),
        s AS (
            SELECT b."account", b."book", b."debit_total", b."credit_total", b."month_start"
            FROM "books_accounts" AS a INDEXED BY "ix_books_accounts:book,detail_type"
            CROSS JOIN "books_account_balances" AS b INDEXED BY "ix_books_account_balances:account,period"
                ON b."account" = a."id" AND b."period" = ${period}
            WHERE a."book" = ${book})
        SELECT coalesce(s."account", g.account) AS "account", ${period} AS "period",
               CAST(coalesce(s."debit_total", 0) AS TEXT) AS "storedDebit",
               CAST(coalesce(s."credit_total", 0) AS TEXT) AS "storedCredit",
               CAST(coalesce(g.debit, 0) AS TEXT) AS "ledgerDebit",
               CAST(coalesce(g.credit, 0) AS TEXT) AS "ledgerCredit",
               coalesce(s."month_start", '') AS "storedMonthStart",
               count(*) OVER () AS "count"
        FROM s FULL JOIN g ON g.account = s."account"
        WHERE s."account" IS NULL OR g.account IS NULL OR s."book" <> ${book}
            OR s."debit_total" <> g.debit OR s."credit_total" <> g.credit OR s."month_start" <> ${from}
        ORDER BY 1
        LIMIT ${LISTED}`
}

/**
 * Removes each month row of the month that has no posted line.
 *
 * Raw SQL runs no rule, validation or hook, and writes no log entry. That is safe: the rows are derived from the lines,
 * no client writes them, and the run of the rebuild says what it changed.
 */
export const removeStrayMonths = (db: Tx, book: string, period: string) => {
    const { from, to } = daysOf(period)
    return db.sql`
        DELETE FROM "books_account_balances" INDEXED BY "ix_books_account_balances:account,period"
        WHERE "account" IN (
                SELECT "id" FROM "books_accounts" INDEXED BY "ix_books_accounts:book,detail_type"
                WHERE "book" = ${book})
            AND "period" = ${period}
            AND NOT EXISTS (
                SELECT 1 FROM "books_journal_lines" AS l INDEXED BY "ix_books_journal_lines:account,date"
                WHERE l."account" = "books_account_balances"."account"
                    AND l."date" >= ${from} AND l."date" <= ${to} AND l."posted" = 1)`
}

/**
 * Writes the month rows of one month from its posted lines. It changes only a row that differs.
 *
 * The reason that raw SQL is safe is the one of `removeStrayMonths`: each value is a sum of posted lines.
 */
export const writeMonths = (
    db: Tx,
    rows: { book: string; period: string; currency: string; prefix: string }
) => {
    const { from, to } = daysOf(rows.period)
    return db.sql`
        INSERT INTO "books_account_balances"
            ("id", "book", "account", "period", "month_start", "debit_total", "credit_total", "currency")
        SELECT substr(${rows.prefix}, 1, 22)
            || substr('0123456789ABCDEFGHJKMNPQRSTVWXYZ', 1 + ((n >> 15) & 31), 1)
            || substr('0123456789ABCDEFGHJKMNPQRSTVWXYZ', 1 + ((n >> 10) & 31), 1)
            || substr('0123456789ABCDEFGHJKMNPQRSTVWXYZ', 1 + ((n >> 5) & 31), 1)
            || substr('0123456789ABCDEFGHJKMNPQRSTVWXYZ', 1 + (n & 31), 1),
            ${rows.book}, account, ${rows.period}, ${from}, debit, credit, ${rows.currency}
        FROM (
            SELECT l."account" AS account, sum(l."debit") AS debit, sum(l."credit") AS credit,
                   row_number() OVER (ORDER BY l."account") AS n
            FROM "books_accounts" AS a INDEXED BY "ix_books_accounts:book,detail_type"
            CROSS JOIN "books_journal_lines" AS l INDEXED BY "ix_books_journal_lines:account,date"
                ON l."account" = a."id" AND l."date" >= ${from} AND l."date" <= ${to} AND l."posted" = 1
            WHERE a."book" = ${rows.book}
            GROUP BY l."account")
        WHERE true
        ON CONFLICT ("account", "period") DO UPDATE SET
            "book" = excluded."book", "month_start" = excluded."month_start",
            "debit_total" = excluded."debit_total", "credit_total" = excluded."credit_total"
        WHERE "book" <> excluded."book" OR "month_start" <> excluded."month_start"
            OR "debit_total" <> excluded."debit_total" OR "credit_total" <> excluded."credit_total"`
}

/** The totals of the accounts of a book that are not the sums of their month rows. It reads only. */
export const totalDrifts = (db: Tx, book: string) => db.sql<Counted<TotalDrift>>`
    WITH g AS (
        SELECT b."account" AS account, sum(b."debit_total") AS debit, sum(b."credit_total") AS credit
        FROM "books_accounts" AS a INDEXED BY "ix_books_accounts:book,detail_type"
        CROSS JOIN "books_account_balances" AS b INDEXED BY "ix_books_account_balances:account,period"
            ON b."account" = a."id"
        WHERE a."book" = ${book}
        GROUP BY b."account"),
    s AS (
        SELECT t."account", t."book", t."debit_total", t."credit_total"
        FROM "books_accounts" AS a INDEXED BY "ix_books_accounts:book,detail_type"
        CROSS JOIN "books_account_totals" AS t INDEXED BY "ix_books_account_totals:account" ON t."account" = a."id"
        WHERE a."book" = ${book})
    SELECT coalesce(s."account", g.account) AS "account",
           CAST(coalesce(s."debit_total", 0) AS TEXT) AS "storedDebit",
           CAST(coalesce(s."credit_total", 0) AS TEXT) AS "storedCredit",
           CAST(coalesce(g.debit, 0) AS TEXT) AS "ledgerDebit",
           CAST(coalesce(g.credit, 0) AS TEXT) AS "ledgerCredit",
           count(*) OVER () AS "count"
    FROM s FULL JOIN g ON g.account = s."account"
    WHERE s."account" IS NULL OR g.account IS NULL OR s."book" <> ${book}
        OR s."debit_total" <> g.debit OR s."credit_total" <> g.credit
    ORDER BY 1
    LIMIT ${LISTED}`

/**
 * Removes each total of an account of the book that has no month row.
 *
 * The reason that raw SQL is safe is the one of `removeStrayMonths`: a total is derived from the month rows.
 */
export const removeStrayTotals = (db: Tx, book: string) => db.sql`
    DELETE FROM "books_account_totals" INDEXED BY "ix_books_account_totals:account"
    WHERE "account" IN (
            SELECT "id" FROM "books_accounts" INDEXED BY "ix_books_accounts:book,detail_type" WHERE "book" = ${book})
        AND NOT EXISTS (
            SELECT 1 FROM "books_account_balances" AS b INDEXED BY "ix_books_account_balances:account,period"
            WHERE b."account" = "books_account_totals"."account")`

/**
 * Writes the totals of a book from its month rows. It changes only a row that differs.
 *
 * The reason that raw SQL is safe is the one of `removeStrayMonths`: each value is a sum of month rows.
 */
export const writeTotals = (db: Tx, rows: { book: string; currency: string; prefix: string }) =>
    db.sql`
    INSERT INTO "books_account_totals"
        ("id", "book", "account", "debit_total", "credit_total", "currency")
    SELECT substr(${rows.prefix}, 1, 22)
        || substr('0123456789ABCDEFGHJKMNPQRSTVWXYZ', 1 + ((n >> 15) & 31), 1)
        || substr('0123456789ABCDEFGHJKMNPQRSTVWXYZ', 1 + ((n >> 10) & 31), 1)
        || substr('0123456789ABCDEFGHJKMNPQRSTVWXYZ', 1 + ((n >> 5) & 31), 1)
        || substr('0123456789ABCDEFGHJKMNPQRSTVWXYZ', 1 + (n & 31), 1),
        ${rows.book}, account, debit, credit, ${rows.currency}
    FROM (
        SELECT b."account" AS account, sum(b."debit_total") AS debit, sum(b."credit_total") AS credit,
               row_number() OVER (ORDER BY b."account") AS n
        FROM "books_accounts" AS a INDEXED BY "ix_books_accounts:book,detail_type"
        CROSS JOIN "books_account_balances" AS b INDEXED BY "ix_books_account_balances:account,period"
            ON b."account" = a."id"
        WHERE a."book" = ${rows.book}
        GROUP BY b."account")
    WHERE true
    ON CONFLICT ("account") DO UPDATE SET
        "book" = excluded."book", "debit_total" = excluded."debit_total", "credit_total" = excluded."credit_total"
    WHERE "book" <> excluded."book"
        OR "debit_total" <> excluded."debit_total" OR "credit_total" <> excluded."credit_total"`

/**
 * The posted and void entries of one month whose debits, credits and stored total are not one amount. Nothing repairs
 * them. It reads only.
 */
export const entryDrifts = (db: Tx, book: string, period: string) => {
    const { from, to } = daysOf(period)
    return db.sql<Counted<EntryDrift>>`
        SELECT e."id" AS "entry", coalesce(e."number", '') AS "number", e."status" AS "status",
               CAST(e."total" AS TEXT) AS "total",
               CAST(coalesce(sum(l."debit"), 0) AS TEXT) AS "debits",
               CAST(coalesce(sum(l."credit"), 0) AS TEXT) AS "credits",
               count(*) OVER () AS "count"
        FROM "books_journal_entries" AS e INDEXED BY "ix_books_journal_entries:book,date"
        LEFT JOIN "books_journal_lines" AS l INDEXED BY "ix_books_journal_lines:entry,position" ON l."entry" = e."id"
        WHERE e."book" = ${book} AND e."date" >= ${from} AND e."date" <= ${to} AND e."status" IN ('posted', 'void')
        GROUP BY e."id"
        HAVING coalesce(sum(l."debit"), 0) <> coalesce(sum(l."credit"), 0) OR coalesce(sum(l."debit"), 0) <> e."total"
        ORDER BY e."date", e."id"
        LIMIT ${LISTED}`
}

/**
 * The lines whose stamp does not agree with their entry of the month: a line of a posted or void entry with no stamp or
 * another date, and a line of a draft with a stamp. Nothing repairs them. It reads only.
 */
export const lineDrifts = (db: Tx, book: string, period: string) => {
    const { from, to } = daysOf(period)
    return db.sql<Counted<Omit<LineDrift, 'posted'> & { posted: number }>>`
        SELECT l."id" AS "line", l."entry" AS "entry", e."status" AS "entryStatus", l."posted" AS "posted",
               coalesce(l."date", '') AS "date", e."date" AS "entryDate",
               count(*) OVER () AS "count"
        FROM "books_journal_entries" AS e INDEXED BY "ix_books_journal_entries:book,date"
        CROSS JOIN "books_journal_lines" AS l INDEXED BY "ix_books_journal_lines:entry,position" ON l."entry" = e."id"
        WHERE e."book" = ${book} AND e."date" >= ${from} AND e."date" <= ${to}
            AND ((e."status" IN ('posted', 'void') AND (l."posted" = 0 OR l."date" IS NOT e."date"))
                OR (e."status" = 'draft' AND (l."posted" = 1 OR l."date" IS NOT NULL)))
        ORDER BY l."entry", l."position", l."id"
        LIMIT ${LISTED}`
}

/** The runs in work that had no step since `before`, and a run with no time of a step. It reads only. */
export const staleRuns = (db: Tx, before: number, limit: number) => db.sql<{ id: string }>`
    SELECT "id" AS "id" FROM "books_repair_runs" INDEXED BY "ix_books_repair_runs:state,beat_at"
    WHERE "state" IN ('waiting', 'running') AND ("beat_at" IS NULL OR "beat_at" < ${before})
    LIMIT ${limit}`

// The automatic reversals. An entry waits for one while it is posted and no entry that is no draft reverses it: a
// reversal that was posted settles it, also after the void of that reversal

/** Where a run of the sweep goes on: after this entry, in the order of the day and the id. */
export interface Due {
    id: string
    on: string
}

/**
 * The next posted entries whose auto-reverse day has come, after `after`. An archived book is read-only, so its entries
 * wait. It reads only.
 */
export const dueReversals = (db: Tx, today: string, after: Due, limit: number) => db.sql<Due>`
    SELECT e."id" AS "id", e."auto_reverse_on" AS "on"
    FROM "books_journal_entries" AS e INDEXED BY "ix_books_journal_entries:status,auto_reverse_on"
    WHERE e."status" = 'posted' AND e."auto_reverse_on" <= ${today}
        AND (e."auto_reverse_on", e."id") > (${after.on}, ${after.id})
        AND NOT EXISTS (
            SELECT 1 FROM "books_journal_entries" AS r INDEXED BY "ix_books_journal_entries:reverses"
            WHERE r."reverses" = e."id" AND r."status" <> 'draft')
        AND NOT EXISTS (
            SELECT 1 FROM "books_books" AS b INDEXED BY "sqlite_autoindex_books_books_1"
            WHERE b."id" = e."book" AND b."archived" = 1)
    ORDER BY e."auto_reverse_on", e."id"
    LIMIT ${limit}`

/** Whether one entry still waits, for the transaction that reverses it. It reads only. */
export async function isDue(db: Tx, today: string, entry: string) {
    const found = await db.sql`
        SELECT 1 AS "due"
        FROM "books_journal_entries" AS e INDEXED BY "sqlite_autoindex_books_journal_entries_1"
        WHERE e."id" = ${entry} AND e."status" = 'posted' AND e."auto_reverse_on" <= ${today}
            AND NOT EXISTS (
                SELECT 1 FROM "books_journal_entries" AS r INDEXED BY "ix_books_journal_entries:reverses"
                WHERE r."reverses" = e."id" AND r."status" <> 'draft')
            AND NOT EXISTS (
                SELECT 1 FROM "books_books" AS b INDEXED BY "sqlite_autoindex_books_books_1"
                WHERE b."id" = e."book" AND b."archived" = 1)`
    return found.length > 0
}

/** The first entry of a book that waits for a reversal on or before a close date. It reads only. */
export async function pendingBefore(db: Tx, book: string, closeDate: string) {
    const [row] = await db.sql<{ doc_type: string; number: string | null; on: string }>`
        SELECT e."doc_type" AS "doc_type", e."number" AS "number", e."auto_reverse_on" AS "on"
        FROM "books_journal_entries" AS e INDEXED BY "ix_books_journal_entries:status,auto_reverse_on"
        WHERE e."status" = 'posted' AND e."auto_reverse_on" <= ${closeDate} AND e."book" = ${book}
            AND NOT EXISTS (
                SELECT 1 FROM "books_journal_entries" AS r INDEXED BY "ix_books_journal_entries:reverses"
                WHERE r."reverses" = e."id" AND r."status" <> 'draft')
        ORDER BY e."auto_reverse_on", e."id"
        LIMIT 1`
    return row
}
