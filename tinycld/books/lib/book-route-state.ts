import type { CurrentBook } from '../hooks/useBook'
import { landingSlug, legacyRedirect, scopeBook } from './book-routes'
import { RESERVED_BOOK_SLUGS } from './book-slug'

type RouteBook = CurrentBook

// The readable-books read and the stored last book, as hooks/useBookRoute.ts reads them.
export type BooksRead<B extends RouteBook> = {
    books: readonly B[]
    isReady: boolean
    isError: boolean
    hasHydrated: boolean
    lastSlug: string | undefined
}

export type LandingState =
    | { kind: 'loading' }
    | { kind: 'error' }
    | { kind: 'ready'; slug: string | null }

export type BookRouteState<B> =
    | { kind: 'loading' }
    | { kind: 'error' }
    | { kind: 'legacy'; href: string }
    | { kind: 'missing' }
    | { kind: 'ready'; book: B; readError?: true }

// A failed books read is an error at once: its isReady never turns true, so waiting for it
// would hold Books on a spinner.
export function landingState<B extends RouteBook>(read: BooksRead<B>): LandingState {
    if (read.isError) return { kind: 'error' }
    if (!read.isReady || !read.hasHydrated) return { kind: 'loading' }
    return { kind: 'ready', slug: landingSlug(read.books, read.lastSlug) }
}

// What screens/[bookSlug] shows for the URL's first segment. A route name in that place
// (an old link with `invoices/…` right after the Books prefix) is a legacy link to the landing book.
//
// `heldBook` is the URL's book as the read last gave it. A ready read can later fail or
// reload (TanStack DB lets a ready live query move to error, for example when a source
// collection errors or a later subset load fails, and a Retry reloads the read). The book
// is then kept, with `readError` on a failure, so the book's screens stay mounted and a form
// being typed is not lost. The error frame shows only when no book has resolved.
export function resolveBookRoute<B extends RouteBook>(
    input: BooksRead<B> & { slug: string; href: string; heldBook?: RouteBook }
): BookRouteState<RouteBook> {
    if (RESERVED_BOOK_SLUGS.has(input.slug)) {
        const landing = landingState(input)
        if (landing.kind !== 'ready') return landing
        const target = landing.slug ? legacyRedirect(input.href, landing.slug) : null
        return target ? { kind: 'legacy', href: target } : { kind: 'missing' }
    }
    if (input.isError || !input.isReady) {
        const held = input.heldBook?.slug === input.slug ? input.heldBook : undefined
        if (held && input.isError) return { kind: 'ready', book: held, readError: true }
        if (held) return { kind: 'ready', book: held }
        return input.isError ? { kind: 'error' } : { kind: 'loading' }
    }
    const found = findRouteBook(input.books, input.slug)
    return found ? { kind: 'ready', book: found } : { kind: 'missing' }
}

// The URL's book in the read, in the shape the book layout keeps.
export function findRouteBook(books: readonly RouteBook[], slug: string): RouteBook | undefined {
    const found = books.find(book => book.slug === slug)
    if (!found) return undefined
    const { id, name, archived, default_level } = found
    return { id, slug, name, archived, default_level }
}

// The book on screen stays while its delete is sent and the move to another book runs:
// once the server removes the row the URL's book is missing, and that frame would replace
// the screens (and the delete dialog) for a moment before the move.
export function holdLeavingBook<B extends { slug: string }>(
    route: BookRouteState<B>,
    input: { slug: string; lastBook: B | undefined; leavingSlug: string | null }
): BookRouteState<B> {
    const { slug, lastBook, leavingSlug } = input
    if (route.kind !== 'missing' || !lastBook || leavingSlug !== slug) return route
    return lastBook.slug === slug ? { kind: 'ready', book: lastBook } : route
}

// The book the layout keeps for its URL slug from one read to the next (resolveBookRoute's
// `heldBook`). A settled read that lists the book gives it, and a read that is not settled
// keeps it. A settled read that no longer lists it drops it (deleted, or access lost), so a
// later reload cannot bring its screens back; only while its delete is sent is it kept, for
// holdLeavingBook.
export function nextHeldBook<B extends { slug: string }>(
    held: B | undefined,
    input: { found: B | undefined; isSettled: boolean; slug: string; leavingSlug: string | null }
): B | undefined {
    if (input.found) return input.found
    if (!input.isSettled || input.leavingSlug === input.slug) return held
    return undefined
}

// Where the layout of a book that this device deleted goes: the landing book, so no screen
// of the deleted book stays on Books' outer stack or comes back with Back. A missing book
// that was not deleted here (a wrong link, or access lost) shows the missing frame.
export function deletedBookTarget(input: {
    route: { kind: BookRouteState<unknown>['kind'] }
    isDeleted: boolean
    landing: LandingState
}): string | null {
    const { route, isDeleted, landing } = input
    if (route.kind !== 'missing' || !isDeleted || landing.kind !== 'ready') return null
    return landing.slug
}

export type ScopedBookState<B> =
    | { kind: 'waiting' }
    | { kind: 'error' }
    | { kind: 'ready'; book: B }

// The book of a Books surface outside the book routes (sidebar, core Settings panels, the
// setup step). It waits for the persisted last book, so the choice never starts on the
// default book and then switches. A failed read with no book to show is an error, so the
// surface offers a Retry instead of staying blank.
export function scopedBookState<B extends { slug: string; archived: boolean }>(input: {
    books: readonly B[]
    isError: boolean
    hasHydrated: boolean
    lastSlug: string | undefined
    slug?: string | null
    pick: 'current' | 'first'
}): ScopedBookState<B> {
    const { books, slug, lastSlug, pick } = input
    const book = input.hasHydrated ? scopeBook(books, { slug, lastSlug, pick }) : null
    if (book) return { kind: 'ready', book }
    return input.isError ? { kind: 'error' } : { kind: 'waiting' }
}
