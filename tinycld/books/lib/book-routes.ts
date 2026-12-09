import { APP_PREFIX } from '@tinycld/core/lib/org-routes'
import { isUsableSlug } from './book-slug'

// Every Books URL is /a/books/<book slug>/<screen>. This file and lib/book-slug.ts are the
// only runtime files that spell the Books route prefix (tests/book-paths.test.ts).
const BOOKS = 'books'
const BOOKS_PATH = `${APP_PREFIX}/${BOOKS}`

export function bookPath(slug: string, rest = ''): string {
    return rest ? `${BOOKS}/${slug}/${rest}` : `${BOOKS}/${slug}`
}

// For links that the legacy route or the landing resolves to a book; a link inside a
// book goes through bookPath.
export function slugLessPath(rest: string): string {
    return `${BOOKS}/${rest}`
}

function segmentsUnderBooks(pathname: string): string[] | null {
    if (pathname !== BOOKS_PATH && !pathname.startsWith(`${BOOKS_PATH}/`)) return null
    return pathname.slice(BOOKS_PATH.length).split('/').filter(Boolean)
}

function pathOf(href: string): string {
    const query = href.indexOf('?')
    return query === -1 ? href : href.slice(0, query)
}

export function bookSlugFromPathname(pathname: string): string | null {
    const first = segmentsUnderBooks(pathname)?.[0]
    return first && isUsableSlug(first) ? first : null
}

export function bookRelativePath(pathname: string): string {
    const rest = segmentsUnderBooks(pathname)?.slice(1) ?? []
    return `/${rest.join('/')}`
}

// The book-relative route pattern (`customers/[id]`, '' for the book root) of a route file
// of the router's route tree, by its context key (`./a/(app)/books/[bookSlug]/customers/[id].tsx`).
// Null for a layout and for a file that is not a book screen.
export function bookRoutePattern(contextKey: string): string | null {
    const segments = contextKey
        .replace(/^\.\//, '')
        .replace(/\.[jt]sx?$/, '')
        .split('/')
        .filter(segment => !/^\(.+\)$/.test(segment))
    const book = segmentsUnderBooks(`/${segments.join('/')}`)
    if (book?.[0] !== '[bookSlug]' || book.length < 2) return null
    const rest = book.slice(1)
    if (rest.at(-1)?.startsWith('_')) return null
    if (rest.at(-1) === 'index') rest.pop()
    return rest.join('/')
}

// A report row's open target, which the server builds with no book (`books/entries/1185`),
// put in the book `slug`. A target that already names a book is left as it is.
export function withBookSlug(path: string, slug: string): string {
    const rest = path.slice(BOOKS.length)
    if (!path.startsWith(BOOKS) || (rest !== '' && !/^[/?#]/.test(rest))) return path
    const tail = rest.replace(/^\//, '')
    const first = tail.split(/[/?#]/)[0] ?? ''
    if (first && isUsableSlug(first)) return path
    return tail === '' || /^[?#]/.test(tail)
        ? `${bookPath(slug)}${tail}`
        : `${bookPath(slug)}/${tail}`
}

export function legacyTargetHref(href: string, slug: string): string | null {
    if (segmentsUnderBooks(pathOf(href)) === null) return null
    const rest = href.slice(BOOKS_PATH.length).replace(/^\//, '')
    return rest.startsWith('?') || rest === ''
        ? `${bookPath(slug)}${rest}`
        : `${bookPath(slug)}/${rest}`
}

// A path whose first segment is already a usable slug is never redirected: when that
// book does not exist or has no such screen the caller shows BookMissing, so a redirect
// cannot put a second slug in front and loop.
export function legacyRedirect(href: string, landing: string): string | null {
    const segments = segmentsUnderBooks(pathOf(href))
    if (segments === null) return null
    const first = segments[0]
    if (first && isUsableSlug(first)) return null
    return legacyTargetHref(href, landing)
}

type PickableBook = { slug: string; archived: boolean }

// The book to open when nothing names one. An archived book is read-only history, so it is
// the choice only when every book is archived. Books arrive oldest first.
export function defaultBook<B extends PickableBook>(books: readonly B[]): B | null {
    return books.find(book => !book.archived) ?? books[0] ?? null
}

export function landingSlug(
    books: readonly PickableBook[],
    lastSlug: string | undefined
): string | null {
    if (lastSlug && books.some(book => book.slug === lastSlug)) return lastSlug
    return defaultBook(books)?.slug ?? null
}

// The book a screen outside the book routes works in.
export function scopeBook<B extends PickableBook>(
    books: readonly B[],
    input: { slug?: string | null; lastSlug?: string; pick: 'current' | 'first' }
): B | null {
    if (input.pick === 'first') return defaultBook(books)
    const named = input.slug ? books.find(book => book.slug === input.slug) : undefined
    if (named) return named
    const landing = landingSlug(books, input.lastSlug)
    return books.find(book => book.slug === landing) ?? null
}
