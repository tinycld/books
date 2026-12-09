import { useAuth } from '@tinycld/core/lib/auth'
import { useToastStore } from '@tinycld/core/lib/stores/toast-store'
import { useUrl } from '@tinycld/core/lib/use-url'
import { useIsFocused } from 'expo-router'
import { useEffect, useLayoutEffect, useRef } from 'react'
import {
    type BookRouteState,
    deletedBookTarget,
    findRouteBook,
    holdLeavingBook,
    landingState,
    nextHeldBook,
    resolveBookRoute,
} from '../lib/book-route-state'
import { crossBookNotice } from '../lib/search-target'
import { useBookStore } from '../stores/book-store'
import { resetBookScopedStores } from '../stores/reset-book-stores'
import type { CurrentBook } from './useBook'
import { useReadableBooks } from './useReadableBooks'

export type BookRoute = BookRouteState<CurrentBook>

function useBooksRead() {
    const { books, isReady, isError } = useReadableBooks()
    const { user } = useAuth()
    const hasHydrated = useBookStore(s => s.hasHydrated)
    const lastSlug = useBookStore(s => s.lastSlugByUser[user.id])
    return { books, isReady, isError, hasHydrated, lastSlug }
}

// The book a slug-less link opens: the one the user last opened on this device, else the
// oldest readable book that is not archived (lib/book-routes.ts defaultBook). It waits for both the books and the stored last book, so the
// landing does not open the oldest book and then switch.
export function useLandingSlug() {
    return landingState(useBooksRead())
}

// The URL's book as the reads last gave it (lib/book-route-state.ts nextHeldBook). The ref
// is written only after a commit, so a render that React discards cannot change it.
function useHeldBook(input: {
    books: readonly CurrentBook[]
    slug: string
    isSettled: boolean
    leavingSlug: string | null
}) {
    const { books, ...rest } = input
    const held = useRef<CurrentBook | undefined>(undefined)
    const found = rest.isSettled ? findRouteBook(books, rest.slug) : undefined
    const book = nextHeldBook(held.current, { ...rest, found })
    useLayoutEffect(() => {
        held.current = book
    })
    return book
}

// What screens/[bookSlug] shows for the URL's first segment (lib/book-route-state.ts).
export function useBookRoute(slug: string): BookRoute {
    const read = useBooksRead()
    const href = useUrl().href
    const leavingSlug = useBookStore(s => s.leavingSlug)
    const isSettled = read.isReady && !read.isError
    const lastBook = useHeldBook({ books: read.books, slug, isSettled, leavingSlug })
    const route = resolveBookRoute({ ...read, slug, href, heldBook: lastBook })
    return holdLeavingBook(route, { slug, lastBook, leavingSlug })
}

// The book a layout of a book deleted on this device moves to (deletedBookTarget), or null.
export function useDeletedBookTarget(slug: string, route: BookRoute): string | null {
    const { user } = useAuth()
    const isDeleted = useBookStore(s => s.deletedSlugsByUser[user.id]?.includes(slug) === true)
    const landing = useLandingSlug()
    return deletedBookTarget({ route, isDeleted, landing })
}

// Makes `book` the store's current book, for the code that has no React context (core's
// report registry). An effect, because it writes an external store. Gives true once the
// store holds the book, so the screens wait and their first report run sees it.
//
// Only the focused book enters. Books' outer stack can hold two books (a cross-book search
// hit pushes one over another); the one below drops its stack while the other is entered,
// and enters again when it is focused (Back, or the switcher popping back to it).
//
// It waits for the persisted last books: an entry before them would be overwritten when
// storage arrives, and a later landing would open a stale book.
export function useEnterBook(book: CurrentBook | null) {
    const { user } = useAuth()
    const isFocused = useIsFocused()
    const hasHydrated = useBookStore(s => s.hasHydrated)
    const currentId = useBookStore(s => (s.current?.userId === user.id ? s.current.id : undefined))
    const bookId = book?.id
    const bookSlug = book?.slug
    const bookName = book?.name
    useEffect(() => {
        if (!hasHydrated || !isFocused || !bookId || !bookSlug || bookName === undefined) return
        const { current, searchTargetSlug } = useBookStore.getState()
        // Another user's entry on this device (core's sign-out keeps Zustand) is no previous
        // book of this user, but its book-scoped state must still go.
        const previousId = current?.userId === user.id ? current.id : null
        // A hit opened from outside Books may land in the book already entered; entering it
        // again clears the search target.
        if (previousId === bookId && searchTargetSlug === null) return
        const notice = crossBookNotice({
            searchTargetSlug,
            previousId,
            book: { id: bookId, slug: bookSlug, name: bookName },
        })
        if (notice) {
            useToastStore.getState().addToast({ title: notice, variant: 'info', duration: 3000 })
        }
        // A switch or another user, not the first entry: the stores still hold the left
        // book's record ids.
        if (current && previousId !== bookId) resetBookScopedStores()
        useBookStore.getState().enter(user.id, { id: bookId, slug: bookSlug })
    }, [hasHydrated, isFocused, bookId, bookSlug, bookName, user.id])
    return bookId !== undefined && currentId === bookId
}
