// What a customer owes and what is owed to a vendor: the posted lines that name the party, on accounts receivable or on
// accounts payable. No row keeps it: one page shows the balance of one party. A draft has no posted line, and the two
// entries of a void cancel

import type { Tx } from 'ferrobase:server'

interface Asked {
    book: string
    id: string
}

// Each statement names its indexes (G215). The book is a filter too: a party of another book gives no row, as an id
// that does not exist.
//
// The sum is debits less credits, as text: a party can be on two accounts, and the totals of each one stay below 2^53,
// so their sum can pass it, where a number of JavaScript is wrong

const customerBalance = (db: Tx, { book, id }: Asked) => db.sql<{ net: string }>`
    SELECT CAST(coalesce(sum(l."debit" - l."credit"), 0) AS TEXT) AS "net"
    FROM "books_journal_lines" AS l INDEXED BY "ix_books_journal_lines:customer"
    CROSS JOIN "books_accounts" AS a INDEXED BY "sqlite_autoindex_books_accounts_1" ON a."id" = l."account"
    WHERE l."customer" = ${id} AND l."posted" = 1 AND a."type" = 'accounts_receivable' AND l."book" = ${book}`

const vendorBalance = (db: Tx, { book, id }: Asked) => db.sql<{ net: string }>`
    SELECT CAST(coalesce(sum(l."debit" - l."credit"), 0) AS TEXT) AS "net"
    FROM "books_journal_lines" AS l INDEXED BY "ix_books_journal_lines:vendor"
    CROSS JOIN "books_accounts" AS a INDEXED BY "sqlite_autoindex_books_accounts_1" ON a."id" = l."account"
    WHERE l."vendor" = ${id} AND l."posted" = 1 AND a."type" = 'accounts_payable' AND l."book" = ${book}`

export const balanceStatements = { customer: customerBalance, vendor: vendorBalance }

/** The caller has checked that the person reads the book. */
export async function balanceOfParty(db: Tx, party: keyof typeof balanceStatements, asked: Asked) {
    const [row] = await balanceStatements[party](db, asked)
    return row?.net ?? '0'
}
