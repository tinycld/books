// The close date of a book. A post reads it in its transaction, so a change of the settings and a post have an order

import { reject, type Tx } from 'ferrobase:server'
import { postClosedMessage } from '@tinycld/books/shared/messages'

/** The close date of the book, or null. */
export async function closeDateOf(tx: Tx, book: string): Promise<string | null> {
    const [settings] = await tx.find('books/settings', {
        where: { book: { _eq: book } },
        fields: ['close_date'],
        limit: 1,
    })
    return settings?.close_date || null
}

export interface PeriodInput {
    book: string
    day: string
    /** Null for a job: no override opens a closed period for it */
    actor: string | null
    now: number
}

/**
 * Refuses a day on or before the close date of the book, unless the actor has an override of this book that did not
 * expire. The result is the id of that override, and null for a day after the close date.
 */
export async function requireOpenPeriod(
    tx: Tx,
    { book, day, actor, now }: PeriodInput
): Promise<string | null> {
    const closeDate = await closeDateOf(tx, book)
    if (closeDate === null || day > closeDate) return null
    const found =
        actor === null
            ? []
            : await tx.find('books/close_overrides', {
                  where: { user: { _eq: actor }, book: { _eq: book }, expires_at: { _gt: now } },
                  orderBy: [{ field: 'expires_at', direction: 'desc' }],
                  fields: ['expires_at'],
                  limit: 1,
              })
    const [override] = found
    if (override === undefined) {
        throw reject('post_closed', postClosedMessage(closeDate, day), { field: 'date' })
    }
    return override.id
}
