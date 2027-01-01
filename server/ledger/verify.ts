// The check of the balances of a book against its lines, month by month. It reads only. A later area adds what it
// checks to `verifyParts`. The server tests run it on the database file too, so this file takes only types from the
// server module
//
// Not found: a line whose entry is gone. The relation is `cascade`, so only a raw delete of an entry leaves one

import type { Tx } from 'ferrobase:server'
import { repairStuckMessage } from '@tinycld/books/shared/messages'
import { type BookDrifts, joinDrifts, noDrifts } from '@tinycld/books/shared/repair-report'
import { entryDrifts, lineDrifts, monthDrifts, nextMonth, totalDrifts } from './sql'

export type VerifyPart = (db: Tx, book: string, period: string) => Promise<Partial<BookDrifts>>

type Kind = keyof BookDrifts['counts']

/** The drifts of one kind from the rows of a list, each with the number of all. */
function found<K extends Kind>(kind: K, rows: readonly { count: number }[]) {
    const counts = { ...noDrifts().counts, [kind]: rows[0]?.count ?? 0 }
    const list = rows.map(({ count, ...row }) => row) as BookDrifts[K]
    return { [kind]: list, counts } as Partial<BookDrifts>
}

export const verifyParts: VerifyPart[] = [
    async (db, book, period) => found('balances', await monthDrifts(db, book, period)),
    async (db, book, period) => found('entries', await entryDrifts(db, book, period)),
    async (db, book, period) => {
        const rows = await lineDrifts(db, book, period)
        return found(
            'lines',
            rows.map(row => ({ ...row, posted: row.posted === 1 }))
        )
    },
]

export async function verifyMonth(db: Tx, book: string, period: string): Promise<BookDrifts> {
    let drifts = noDrifts()
    for (const part of verifyParts) drifts = joinDrifts(drifts, await part(db, book, period))
    return drifts
}

/** The totals of the accounts against the month rows, which come after the months of a rebuild. */
export const verifyTotals = async (db: Tx, book: string) =>
    found('totals', await totalDrifts(db, book))

/** Each month of the book and its totals. A book of many years is too much for one transaction of the server. */
export async function verifyBook(db: Tx, book: string): Promise<BookDrifts> {
    let drifts = noDrifts()
    let period = await nextMonth(db, book, '')
    while (period !== null) {
        drifts = joinDrifts(drifts, await verifyMonth(db, book, period))
        const next: string | null = await nextMonth(db, book, period)
        // A date that is no date, from a write to the file, gives its month again, with no end
        if (next !== null && next <= period) throw new Error(repairStuckMessage(period))
        period = next
    }
    return joinDrifts(drifts, await verifyTotals(db, book))
}
