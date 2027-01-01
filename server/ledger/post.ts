// The post of an entry. The rules give no user a status or a stamp, so it writes with full authority

import type { Tx } from 'ferrobase:server'
import { applyToBalances } from './balances'
import { stampLines } from './sql'

export interface PostInput {
    entry: string
    revision: number
}

export async function postEntry(tx: Tx, input: PostInput) {
    const entry = await tx.get('books/journal_entries', input.entry)
    if (entry === null) throw new Error('no entry')
    const currency = entry.currency ?? ''
    await stampLines(tx, entry.id, {
        day: entry.date,
        currency,
        cardPayment: false,
        docType: entry.doc_type,
    })
    await applyToBalances(tx, { entry: entry.id, book: entry.book, day: entry.date, currency })
    await tx.update('books/journal_entries', entry.id, { status: 'posted' }, { record: false })
    return { sequence: 0, number: '', total: entry.total ?? 0, revision: input.revision }
}
