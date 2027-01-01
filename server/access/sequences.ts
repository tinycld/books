// The numbers of the documents of a book. `seed.ts` imports this file too, so it registers no hook

import type { Tx } from 'ferrobase:server'

/** The prefix and the first number of each sequence of a new book. */
export const FRESH_SEQUENCES: Record<string, { prefix: string; next_number: number }> = {
    journal: { prefix: '', next_number: 1 },
    transfer: { prefix: 'TR-', next_number: 1 },
    invoice: { prefix: '', next_number: 1001 },
    sales_receipt: { prefix: '', next_number: 1001 },
    estimate: { prefix: '', next_number: 1001 },
    bill: { prefix: '', next_number: 1001 },
    expense: { prefix: '', next_number: 1001 },
    payment: { prefix: '', next_number: 1001 },
    bill_payment: { prefix: '', next_number: 1001 },
    credit_memo: { prefix: '', next_number: 1001 },
    vendor_credit: { prefix: '', next_number: 1001 },
    vendor_refund: { prefix: '', next_number: 1001 },
    refund_receipt: { prefix: '', next_number: 1001 },
    write_off: { prefix: '', next_number: 1001 },
    deposit: { prefix: '', next_number: 1001 },
    inventory_adjustment: { prefix: 'IA-', next_number: 1 },
    statement: { prefix: 'ST-', next_number: 1001 },
    purchase_order: { prefix: '', next_number: 1001 },
}

/** A transaction, and no `db`: a `db` has `transaction`, and a number that it takes commits alone. */
type OpenTransaction = Pick<Tx, 'sql'> & { transaction?: never }

/**
 * Takes the next number of a document type of a book. Call it in the transaction that writes the document: a refused
 * write then takes no number.
 */
export async function allocateNumber(
    tx: OpenTransaction,
    book: string,
    docType: string
): Promise<{ sequence: number; number: string }> {
    // Raw SQL runs no hook, no validation and no audit entry. The two numbers come from a row that was validated, and
    // the document that gets the number has its own entry. One statement, so two calls never get one number. It names its
    // index: with old statistics SQLite reads the whole table (G215)
    const [row] = await tx.sql<{ sequence: number; prefix: string | null }>`
        UPDATE "books_doc_sequences" INDEXED BY "ix_books_doc_sequences:book,doc_type"
        SET "last_used" = "next_number", "next_number" = "next_number" + 1
        WHERE "book" = ${book} AND "doc_type" = ${docType}
        RETURNING "last_used" AS "sequence", "prefix"`
    if (row === undefined) throw new Error(`books has no number sequence for ${docType}`)
    return { sequence: row.sequence, number: `${row.prefix ?? ''}${row.sequence}` }
}
