import { useAuth } from '@tinycld/core/lib/auth'
import { scopedBookState } from '../lib/book-route-state'
import { useBookStore } from '../stores/book-store'
import { useReadableBooks } from './useReadableBooks'

// The book a surface outside the book routes works in (lib/book-route-state.ts
// scopedBookState), and the books it can choose among.
export function useScopedBook(input: { slug?: string | null; pick: 'current' | 'first' }) {
    const { books, isError } = useReadableBooks()
    const { user } = useAuth()
    const hasHydrated = useBookStore(s => s.hasHydrated)
    const lastSlug = useBookStore(s => s.lastSlugByUser[user.id])
    const state = scopedBookState({ ...input, books, isError, hasHydrated, lastSlug })
    const book = state.kind === 'ready' ? state.book : null
    return { book, books, isError: state.kind === 'error' }
}
