// One entry of the journal with its lines, live
import { usePackage } from '@ferrobase/client/react'
import { eq } from '@tanstack/db'
import { useLiveQuery } from '@tanstack/react-db'
import { log } from '@tinycld/core/client/lib/logger'
import { useRecord } from '@tinycld/core/client/lib/use-record'
import { reloadCrashed } from '../lib/reload-crashed'
import schema from '../schema'
import { useBook } from './use-book'

/** With an empty id there is no entry and nothing loads. */
export function useEntry(id: string) {
    const book = useBook()
    const books = usePackage('books')
    const entries = books.collection(schema.journal_entries)
    const lines = books.collection(schema.journal_lines)
    const { record, isLoading } = useRecord(entries, id)
    const found = useLiveQuery({
        queryKey: ['books-entry-lines', id],
        query: q => (id ? q.from({ line: lines }).where(({ line }) => eq(line.entry, id)) : null),
    })
    const rows = [...(found.data ?? [])].sort(
        (a, b) => (a.position ?? 0) - (b.position ?? 0) || a.id.localeCompare(b.id)
    )
    return {
        // The entry of another book is not one of this screen
        entry: record?.book === book.id ? record : undefined,
        lines: rows,
        isLoading: id !== '' && (isLoading || found.isLoading),
        isError: found.isLoadingError || found.isCrashed,
        retry: () => {
            reloadCrashed(lines, found.collection).catch(error => log.error('books.entry', error))
        },
        /** Reads both again from the server */
        reload: async () => {
            await entries.utils.refetch()
            await found.collection?.reload()
        },
    }
}

export type Entry = NonNullable<ReturnType<typeof useEntry>['entry']>
export type EntryLine = ReturnType<typeof useEntry>['lines'][number]
