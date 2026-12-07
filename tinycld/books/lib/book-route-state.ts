import { landingSlug, legacyRedirect } from './book-routes'
import { RESERVED_BOOK_SLUGS } from './book-slug'

type RouteBook = {
    id: string
    slug: string
    name: string
    archived: boolean
    default_level: 'none' | 'read_only' | 'bookkeeper'
}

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
    | { kind: 'ready'; book: B }

// A failed books read is an error at once: its isReady never turns true, so waiting for it
// would hold Books on a spinner.
export function landingState<B extends RouteBook>(read: BooksRead<B>): LandingState {
    if (read.isError) return { kind: 'error' }
    if (!read.isReady || !read.hasHydrated) return { kind: 'loading' }
    return { kind: 'ready', slug: landingSlug(read.books, read.lastSlug) }
}

// What screens/[bookSlug] shows for the URL's first segment. A route name in that place
// (an old link with `invoices/…` right after the Books prefix) is a legacy link to the landing book.
export function resolveBookRoute<B extends RouteBook>(
    input: BooksRead<B> & { slug: string; href: string }
): BookRouteState<RouteBook> {
    if (RESERVED_BOOK_SLUGS.has(input.slug)) {
        const landing = landingState(input)
        if (landing.kind !== 'ready') return landing
        const target = landing.slug ? legacyRedirect(input.href, landing.slug) : null
        return target ? { kind: 'legacy', href: target } : { kind: 'missing' }
    }
    if (input.isError) return { kind: 'error' }
    if (!input.isReady) return { kind: 'loading' }
    const found = input.books.find(book => book.slug === input.slug)
    if (!found) return { kind: 'missing' }
    const { id, slug, name, archived, default_level } = found
    return { kind: 'ready', book: { id, slug, name, archived, default_level } }
}
