// The entries around one entry: its reversals, the entry that it reverses and the entry that it replaces
import { usePackage } from '@ferrobase/client/react'
import { eq } from '@tanstack/db'
import { useLiveQuery } from '@tanstack/react-db'
import schema from '../schema'
import type { Entry } from './use-entry'

export function useEntryLinks(entry: Entry) {
    const entries = usePackage('books').collection(schema.journal_entries)
    const reversals = useLiveQuery({
        queryKey: ['books-entry-reversals', entry.id],
        query: q => q.from({ e: entries }).where(({ e }) => eq(e.reverses, entry.id)),
    })
    const reversed = useLiveQuery({
        queryKey: ['books-entry-reversed', entry.reverses ?? ''],
        query: q =>
            entry.reverses
                ? q.from({ e: entries }).where(({ e }) => eq(e.id, entry.reverses))
                : null,
    })
    const replaced = useLiveQuery({
        queryKey: ['books-entry-replaced', entry.replaces ?? ''],
        query: q =>
            entry.replaces
                ? q.from({ e: entries }).where(({ e }) => eq(e.id, entry.replaces))
                : null,
    })
    return {
        reversals: reversals.data ?? [],
        // Unknown until the query has answered: a reversed entry must not offer a second reversal
        hasReversals: reversals.isReady,
        reversed: reversed.data?.[0],
        replaced: replaced.data?.[0],
    }
}
