// A large book for the measures of the reports: 100 accounts with posted lines in ten years. The seed of the environment
// `test-books-large` writes it, and so does the speed test into the file of a running server.
//
// The entries, the lines, the month rows and the totals are written with raw SQL. No validation and no hook runs, and the
// log gets no entry. This is safe: this code makes each row, no person gives a value, each entry balances by its form
// (50 debits and 50 credits in equal pairs), each row has the id of the seeded book `main`, so no other book changes,
// and `large-book.test.ts` checks the balances (`verifyBook`). The seed refuses a database only when it has a book with
// the slug of a test book and another id. Each statement is a static text with bound values

import { ACCOUNT_TYPES } from '@tinycld/books/shared/account-types'

export const LARGE_ENV = 'test-books-large'

export const LINES_OF_AN_ENTRY = 100
const YEARS = 10
export const FIRST_YEAR = 2017
/** One statement writes the lines of so many entries: 10,000 rows. */
const ENTRIES_AT_ONCE = 100

// How many accounts of each type have lines. An account at an even place gets debits only, and one at an odd place
// credits only, so a type of the debit side is in the first list
const DEBIT_SIDE = [
    ['bank', 5],
    ['accounts_receivable', 1],
    ['other_current_asset', 4],
    ['fixed_asset', 4],
    ['other_asset', 2],
    ['cost_of_goods_sold', 6],
    ['expense', 26],
    ['other_expense', 2],
] as const
const CREDIT_SIDE = [
    ['accounts_payable', 1],
    ['credit_card', 3],
    ['other_current_liability', 6],
    ['long_term_liability', 3],
    ['equity', 3],
    ['income', 30],
    ['other_income', 4],
] as const

function chartAccount(type: string, detail_type: string, at: number) {
    const name = `${detail_type.replaceAll('_', ' ')} ${String(at).padStart(3, '0')}`
    return {
        type,
        detail_type,
        name,
        name_key: `:${name}`,
        full_name: name,
        number: String(1000 + at * 10),
        currency: 'USD',
    }
}

function detailOf(type: string) {
    const detail = ACCOUNT_TYPES.find(one => one.key === type)?.detailTypes[0]
    if (!detail) throw new Error(`no account type "${type}"`)
    return detail.key
}

const typesOf = (side: readonly (readonly [string, number])[]) =>
    side.flatMap(([type, count]) => Array.from({ length: count }, () => type))

function chart() {
    const debit = typesOf(DEBIT_SIDE)
    const credit = typesOf(CREDIT_SIDE)
    return debit.flatMap((type, at) => {
        const other = credit[at] ?? 'income'
        return [
            chartAccount(type, detailOf(type), at * 2),
            chartAccount(other, detailOf(other), at * 2 + 1),
        ]
    })
}

/** The accounts with lines, in the order of the lines of an entry. */
export const LARGE_CHART = chart()

/** It has no line: the reports compute what it holds from the income and expense of the years before. */
export const RETAINED_EARNINGS = chartAccount('equity', 'retained_earnings', 100)

interface Sql {
    sql(strings: TemplateStringsArray, ...values: (string | number)[]): Promise<unknown>
}

export interface LargeBook {
    book: string
    /** The ids of the accounts of `LARGE_CHART`, in its order. */
    accounts: readonly string[]
    /** The number of lines: a multiple of 1,000, so that each year has whole entries. */
    lines: number
}

const entryId = (at: number) => `01J${String(at).padStart(23, '0')}`

/** The entries `from` to `to`, without `to`. Each year has `perYear` of them, spread over its months. */
const writeEntries = (db: Sql, book: string, from: number, to: number, perYear: number) => db.sql`
    WITH RECURSIVE n(i) AS (
        SELECT CAST(${from} AS INTEGER) UNION ALL SELECT i + 1 FROM n WHERE i < ${to} - 1),
    d(i, y, j, p) AS (
        SELECT i, i / CAST(${perYear} AS INTEGER), i % CAST(${perYear} AS INTEGER), CAST(${perYear} AS INTEGER) FROM n)
    INSERT INTO "books_journal_entries"
        ("id", "book", "date", "status", "doc_type", "origin", "number", "sequence", "number_key", "total",
         "revision", "seen", "currency", "memo", "posted_at")
    SELECT '01J' || printf('%023d', i), ${book},
        printf('%d-%02d-%02d', CAST(${FIRST_YEAR} AS INTEGER) + y, 1 + j * 12 / p, 1 + j % 28),
        'posted', 'journal', 'manual', CAST(i + 1 AS TEXT), i + 1, i + 1, 50 * (100 + i % 900) + 1225,
        1, 1, 'USD', 'Daily entry ' || (i + 1), 1483228800000 + i * 60000
    FROM d`

/** The lines of the entries `from` to `to`: line k and k + 1 of an entry are a debit and a credit of one amount. */
const writeLines = (db: Sql, book: string, accounts: string, from: number, to: number) => db.sql`
    WITH RECURSIVE n(i) AS (
        SELECT CAST(${from} AS INTEGER) * 100 UNION ALL SELECT i + 1 FROM n WHERE i < ${to} * 100 - 1)
    INSERT INTO "books_journal_lines"
        ("id", "book", "entry", "account", "debit", "credit", "memo", "position", "posted", "date", "currency",
         "card_payment", "doc_type")
    SELECT '01K' || printf('%023d', i), ${book}, e."id", json_extract(${accounts}, '$[' || (i % 100) || ']'),
        CASE WHEN i % 2 = 0 THEN 100 + (i / 100) % 900 + (i % 100) / 2 ELSE 0 END,
        CASE WHEN i % 2 = 1 THEN 100 + (i / 100) % 900 + (i % 100) / 2 ELSE 0 END,
        CASE WHEN i % 4 < 2 THEN 'Payment for order ' || (i / 2) ELSE '' END,
        i % 100 + 1, 1, e."date", 'USD', 0, 'journal'
    FROM n CROSS JOIN "books_journal_entries" AS e INDEXED BY "sqlite_autoindex_books_journal_entries_1"
        ON e."id" = '01J' || printf('%023d', i / 100)`

/** The month rows of the entries of one year, whose ids are one range. */
const writeMonths = (db: Sql, book: string, year: number, from: string, to: string) => db.sql`
    INSERT INTO "books_account_balances"
        ("id", "book", "account", "period", "month_start", "debit_total", "credit_total", "currency")
    SELECT '01M' || printf('%03d', ${year}) || printf('%020d', row_number() OVER ()), ${book}, "account",
        substr("date", 1, 7), substr("date", 1, 7) || '-01', sum("debit"), sum("credit"), 'USD'
    FROM "books_journal_lines" INDEXED BY "ix_books_journal_lines:entry,position"
    WHERE "entry" >= ${from} AND "entry" < ${to} AND "posted" = 1
    GROUP BY "account", substr("date", 1, 7)`

const writeTotals = (db: Sql, book: string) => db.sql`
    INSERT INTO "books_account_totals" ("id", "book", "account", "debit_total", "credit_total", "currency")
    SELECT '01N' || printf('%023d', row_number() OVER ()), ${book}, "account",
        sum("debit_total"), sum("credit_total"), 'USD'
    FROM "books_account_balances" INDEXED BY "ix_books_account_balances:book,period"
    WHERE "book" = ${book} GROUP BY "account"`

/** The posted entries of the book, with their lines, month rows and totals. The accounts must be there. */
export async function writeLargeBook(db: Sql, { book, accounts, lines }: LargeBook) {
    const entries = lines / LINES_OF_AN_ENTRY
    const perYear = entries / YEARS
    if (!Number.isInteger(perYear) || accounts.length !== LARGE_CHART.length) {
        throw new Error(
            `a large book has ${LARGE_CHART.length} accounts and whole entries each year`
        )
    }
    const list = JSON.stringify(accounts)
    for (let from = 0; from < entries; from += ENTRIES_AT_ONCE) {
        const to = Math.min(from + ENTRIES_AT_ONCE, entries)
        await writeEntries(db, book, from, to, perYear)
        await writeLines(db, book, list, from, to)
    }
    for (let year = 0; year < YEARS; year++) {
        const [from, to] = [entryId(year * perYear), entryId((year + 1) * perYear)]
        await writeMonths(db, book, year, from, to)
    }
    await writeTotals(db, book)
}
