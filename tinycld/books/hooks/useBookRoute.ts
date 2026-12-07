import { useAuth } from '@tinycld/core/lib/auth'
import { useUrl } from '@tinycld/core/lib/use-url'
import { useEffect } from 'react'
import { landingSlug, legacyRedirect } from '../lib/book-routes'
import { RESERVED_BOOK_SLUGS } from '../lib/book-slug'
import { useBookStore } from '../stores/book-store'
import type { CurrentBook } from './useBook'
import { useReadableBooks } from './useReadableBooks'

export type BookRoute =
    | { kind: 'loading' }
    | { kind: 'legacy'; href: string }
    | { kind: 'missing' }
    | { kind: 'ready'; book: CurrentBook }

// The book a slug-less link opens: the one the user last opened on this device, else the
// oldest readable book. `isReady` waits for both the books and the stored last book, so the
// landing does not open the oldest book and then switch.
export function useLandingSlug() {
    const { books, isReady } = useReadableBooks()
    const { user } = useAuth()
    const hasHydrated = useBookStore(s => s.hasHydrated)
    const lastSlug = useBookStore(s => s.lastSlugByUser[user.id])
    const isLandingReady = isReady && hasHydrated
    return { isReady: isLandingReady, slug: isLandingReady ? landingSlug(books, lastSlug) : null }
}

// What screens/[bookSlug] shows for the URL's first segment. A route name in that place
// (an old `/a/books/invoices/…` link) is a legacy link to the landing book.
export function useBookRoute(slug: string): BookRoute {
    const { books, isReady } = useReadableBooks()
    const landing = useLandingSlug()
    const href = useUrl().href
    if (RESERVED_BOOK_SLUGS.has(slug)) {
        if (!landing.isReady) return { kind: 'loading' }
        const target = landing.slug ? legacyRedirect(href, landing.slug) : null
        return target ? { kind: 'legacy', href: target } : { kind: 'missing' }
    }
    if (!isReady) return { kind: 'loading' }
    const found = books.find(book => book.slug === slug)
    if (!found) return { kind: 'missing' }
    const { id, name, archived, default_level } = found
    return { kind: 'ready', book: { id, slug, name, archived, default_level } }
}

// Makes `book` the store's current book, for the code that has no React context (core's
// report registry). An effect, because it writes an external store. Gives true once the
// store holds the book, so the screens wait and their first report run sees it.
export function useEnterBook(book: CurrentBook | null) {
    const { user } = useAuth()
    const currentId = useBookStore(s => s.current?.id)
    const bookId = book?.id
    const bookSlug = book?.slug
    useEffect(() => {
        if (!bookId || !bookSlug) return
        if (useBookStore.getState().current?.id === bookId) return
        useBookStore.getState().enter(user.id, { id: bookId, slug: bookSlug })
    }, [bookId, bookSlug, user.id])
    return bookId !== undefined && currentId === bookId
}
