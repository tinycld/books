// One entry and its lines as the server has them now. A row in the store can be older: this asks again, and holds the
// rows while `work` runs, which a change and a removal need
import type { FerrobaseCollection } from '@ferrobase/client'
import { createLiveQueryCollection, eq } from '@tanstack/db'
import type schema from '../schema'
import type { StoredEntry } from '../shared/entry-lost'
import { partiesOf, recordsOf } from './entry-values'

const LOAD_MS = 15_000

export class LoadFailed extends Error {
    constructor(cause?: unknown) {
        super('the entry did not load', { cause })
    }
}

type Entries = FerrobaseCollection<typeof schema.journal_entries>
type Lines = FerrobaseCollection<typeof schema.journal_lines>

function within<T>(load: Promise<T>): Promise<T> {
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new LoadFailed()), LOAD_MS)
        load.then(
            value => {
                clearTimeout(timer)
                resolve(value)
            },
            error => {
                clearTimeout(timer)
                reject(new LoadFailed(error))
            }
        )
    })
}

/** `work` gets null for an entry that the server does not have. Throws `LoadFailed` when the server does not answer. */
export async function withServerEntry<T>(
    { entries, lines }: { entries: Entries; lines: Lines },
    id: string,
    work: (stored: ServerEntry | null) => Promise<T>
): Promise<T> {
    // With an order, and a limit for the one row, each is a subscription of its own: a query of a screen could give an
    // answer that is older
    const head = createLiveQueryCollection({
        query: q =>
            q
                .from({ e: entries })
                .where(({ e }) => eq(e.id, id))
                .orderBy(({ e }) => e.id)
                .limit(1),
    })
    const rows = createLiveQueryCollection({
        query: q =>
            q
                .from({ line: lines })
                .where(({ line }) => eq(line.entry, id))
                .orderBy(({ line }) => line.id),
    })
    try {
        await within(Promise.all([head.toArrayWhenReady(), rows.toArrayWhenReady()]))
        const record = head.toArray[0]
        if (!record) return await work(null)
        const sorted = [...rows.toArray].sort(
            (a, b) => (a.position ?? 0) - (b.position ?? 0) || a.id.localeCompare(b.id)
        )
        const parties = partiesOf(sorted)
        const content: StoredEntry = {
            date: record.date,
            memo: record.memo ?? '',
            autoReverseOn: record.auto_reverse_on ?? '',
            lines: recordsOf(sorted).map(line => ({ ...line, ...parties[line.id] })),
            status: record.status ?? 'draft',
            revision: record.revision ?? 0,
        }
        return await work({ content, record, rows: sorted })
    } finally {
        await Promise.all([head.cleanup(), rows.cleanup()])
    }
}

export interface ServerEntry {
    content: StoredEntry
    record: NonNullable<ReturnType<Entries['get']>>
    rows: NonNullable<ReturnType<Lines['get']>>[]
}
