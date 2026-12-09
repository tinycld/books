import { router } from 'expo-router'
import { useBookHref } from './useBookHref'
import type { SaveOutcome } from './useEntrySubmit'
import { useStoredEntryKey } from './useRouteRecordId'

// Where a new form (or a new correction) goes after a save. Replacing keeps the unsaved
// form out of the back stack. A post opens the read view, a draft its own form, and Post &
// new a fresh form that keeps the register's account.
export function useTransferAfterSave(from?: string) {
    const bookHref = useBookHref()
    const keyOf = useStoredEntryKey()
    return (id: string, outcome: SaveOutcome) => {
        if (outcome === 'post-new') {
            const query = from ? `?fromAccountId=${encodeURIComponent(from)}` : ''
            router.replace(bookHref(`transfers/new${query}`))
            return
        }
        router.replace(bookHref(`transfers/${keyOf(id)}`))
    }
}
