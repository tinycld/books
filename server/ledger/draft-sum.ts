// The raw read of the drafts. It is not in `sql.ts`, which the chart of accounts makes at the same time

import type { Tx } from 'ferrobase:server'
import { MAX_TOTAL } from '@tinycld/books/shared/money'

/**
 * The number of lines of a draft and the sum of their debits, held at MAX_TOTAL. It reads only. `total` adds as a float,
 * which cannot overflow as `sum` can: it is exact up to MAX_TOTAL, and above it the limit is the result. A record
 * aggregate gives an error for such a sum, and a draft can be above the limit while a person edits it. The statement
 * names its index (G215).
 */
export async function draftSum(tx: Tx, entry: string) {
    const [row] = await tx.sql<{ count: number; total: number }>`
        SELECT count(*) AS "count",
               CAST(min(total("debit"), ${MAX_TOTAL}) AS INTEGER) AS "total"
        FROM "books_journal_lines" INDEXED BY "ix_books_journal_lines:entry,position"
        WHERE "entry" = ${entry}`
    return { count: row?.count ?? 0, total: row?.total ?? 0 }
}
