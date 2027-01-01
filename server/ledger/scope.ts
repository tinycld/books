// A row links only to rows of its own book

import { type ReadDb, reject } from 'ferrobase:server'
import { OTHER_BOOK } from '@tinycld/books/shared/messages'

export interface BookLink {
    field: string
    collection: 'books/journal_entries' | 'books/accounts'
}

/** The server takes at most 100 values in one list of a filter. */
export const MOST_IN_LIST = 100

export function partsOf<T>(all: readonly T[]): T[][] {
    return Array.from({ length: Math.ceil(all.length / MOST_IN_LIST) }, (_, at) =>
        all.slice(at * MOST_IN_LIST, (at + 1) * MOST_IN_LIST)
    )
}

type Linking = { readonly book: string } & Readonly<Record<string, unknown>>

/**
 * Refuses a link to a row of another book. One read for each linked collection and each 100 ids. A row that is not
 * there passes: the relation refuses it.
 */
export async function checkLinks(
    db: ReadDb,
    rows: readonly Linking[],
    links: readonly BookLink[]
): Promise<void> {
    for (const { field, collection } of links) {
        const ids = [...new Set(rows.flatMap(row => (row[field] ? [String(row[field])] : [])))]
        const books = new Map<string, string>()
        for (const part of partsOf(ids)) {
            const found = await db.find(collection, {
                where: { id: { _in: part } },
                fields: ['book'],
                limit: MOST_IN_LIST,
            })
            for (const { id, book } of found) books.set(id, book)
        }
        const crosses = rows.some(row => {
            const book = books.get(String(row[field]))
            return book !== undefined && book !== row.book
        })
        if (crosses) throw reject('book_link', OTHER_BOOK, { field })
    }
}
