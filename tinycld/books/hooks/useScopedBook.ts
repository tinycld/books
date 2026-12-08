import { useAuth } from '@tinycld/core/lib/auth'
import { scopeBook } from '../lib/book-routes'
import { useBookStore } from '../stores/book-store'
import { useReadableBooks } from './useReadableBooks'

// The book a surface outside the book routes works in, and the books it can choose among.
// No book until the persisted last book is read, so the choice never starts on the oldest
// book and then switches.
export function useScopedBook(input: { slug?: string | null; pick: 'current' | 'first' }) {
    const { books } = useReadableBooks()
    const { user } = useAuth()
    const hasHydrated = useBookStore(s => s.hasHydrated)
    const lastSlug = useBookStore(s => s.lastSlugByUser[user.id])
    const book = hasHydrated ? scopeBook(books, { ...input, lastSlug }) : null
    return { book, books }
}
