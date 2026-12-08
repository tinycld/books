import { router } from 'expo-router'
import { historyHref } from '../lib/history-route'
import { useBookHref } from './useBookHref'

// More → Audit history: pushes the record's history as its own screen, so Back returns to
// the record (spec §3 "Entry points").
export function useOpenHistory(collection: string, id: string): () => void {
    const bookHref = useBookHref()
    return () => router.push(bookHref(historyHref(collection, id)))
}
