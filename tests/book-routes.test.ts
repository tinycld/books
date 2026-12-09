import { describe, expect, it } from 'vitest'
import {
    bookPath,
    bookRelativePath,
    bookRoutePattern,
    bookSlugFromPathname,
    defaultBook,
    landingSlug,
    legacyRedirect,
    legacyTargetHref,
    scopeBook,
    withBookSlug,
} from '~/tinycld/books/lib/book-routes'

describe('bookRoutePattern', () => {
    it.each([
        ['./a/(app)/books/[bookSlug]/customers/[id].tsx', 'customers/[id]'],
        ['./a/(app)/books/[bookSlug]/customers/index.tsx', 'customers'],
        ['./a/(app)/books/[bookSlug]/settings/[section].tsx', 'settings/[section]'],
        ['./a/(app)/books/[bookSlug]/dashboard.tsx', 'dashboard'],
        ['./a/(app)/books/[bookSlug]/index.tsx', ''],
    ])('gives the book-relative pattern of %s', (contextKey, pattern) => {
        expect(bookRoutePattern(contextKey)).toBe(pattern)
    })

    it.each([
        './a/(app)/books/[bookSlug]/_layout.tsx',
        './a/(app)/books/[bookSlug]/customers/_layout.tsx',
        './a/(app)/books/index.tsx',
        './a/(app)/books/[...legacy].tsx',
        './a/(app)/other/[id].tsx',
    ])('gives null for %s, which is not a book screen', contextKey => {
        expect(bookRoutePattern(contextKey)).toBeNull()
    })
})

describe('withBookSlug', () => {
    it.each([
        ['books/entries/1185', 'books/main/entries/1185'],
        ['books/history/books_products/p1', 'books/main/history/books_products/p1'],
        ['books/invoices/new?customerId=c1', 'books/main/invoices/new?customerId=c1'],
        ['books', 'books/main'],
        ['books?x=1', 'books/main?x=1'],
    ])('puts the book in a slug-less target %s', (path, expected) => {
        expect(withBookSlug(path, 'main')).toBe(expected)
    })
    it.each([
        'books/acme/entries/1185',
        'booksy/entries/1',
        'contacts/c1',
    ])('leaves %s as it is', path => {
        expect(withBookSlug(path, 'main')).toBe(path)
    })
})

describe('bookPath', () => {
    it('puts the slug first', () => {
        expect(bookPath('main', 'invoices/[id]')).toBe('books/main/invoices/[id]')
        expect(bookPath('main')).toBe('books/main')
    })
})

describe('bookSlugFromPathname', () => {
    it.each([
        ['/a/books/main/invoices/1001', 'main'],
        ['/a/books/main', 'main'],
        ['/a/books/invoices/1001', null],
        ['/a/books', null],
        ['/a/mail/inbox', null],
    ])('%s → %s', (pathname, slug) => expect(bookSlugFromPathname(pathname)).toBe(slug))
})

describe('bookRelativePath', () => {
    it.each([
        ['/a/books/main/invoices/1001', '/invoices/1001'],
        ['/a/books/main', '/'],
        ['/a/books/main/', '/'],
    ])('%s → %s', (pathname, rest) => expect(bookRelativePath(pathname)).toBe(rest))
})

describe('legacyTargetHref', () => {
    it('keeps the rest and the query', () => {
        expect(legacyTargetHref('/a/books/invoices/new?customerId=c1', 'main')).toBe(
            'books/main/invoices/new?customerId=c1'
        )
        expect(legacyTargetHref('/a/books/sales/invoices', 'acme')).toBe(
            'books/acme/sales/invoices'
        )
        expect(legacyTargetHref('/a/books/history/books_invoices/x1', 'main')).toBe(
            'books/main/history/books_invoices/x1'
        )
    })
    it('refuses a path outside Books', () => {
        expect(legacyTargetHref('/a/mail', 'main')).toBeNull()
    })
})

describe('legacyRedirect', () => {
    it('moves a slug-less or reserved first segment into the landing book', () => {
        expect(legacyRedirect('/a/books/invoices/new?customerId=c1', 'main')).toBe(
            'books/main/invoices/new?customerId=c1'
        )
        expect(legacyRedirect('/a/books/sales/invoices', 'main')).toBe('books/main/sales/invoices')
        expect(legacyRedirect('/a/books/Bad_Slug/x', 'main')).toBe('books/main/Bad_Slug/x')
    })
    it('never redirects a path that already starts with a book slug', () => {
        expect(legacyRedirect('/a/books/main/nope', 'main')).toBeNull()
        expect(legacyRedirect('/a/books/no-such-book/dashboard', 'main')).toBeNull()
        expect(legacyRedirect('/a/books/main/main/nope', 'main')).toBeNull()
    })
    it('refuses a path outside Books', () => {
        expect(legacyRedirect('/a/mail', 'main')).toBeNull()
    })
})

const OLD = { slug: 'old', archived: true }
const MAIN = { slug: 'main', archived: false }
const SECOND = { slug: 'second', archived: false }
const LATE = { slug: 'late', archived: true }

describe('defaultBook', () => {
    it('takes the oldest book that is not archived', () => {
        expect(defaultBook([OLD, MAIN, SECOND])?.slug).toBe('main')
        expect(defaultBook([OLD, LATE, SECOND])?.slug).toBe('second')
    })
    it('takes the oldest archived book only when every book is archived', () => {
        expect(defaultBook([OLD, LATE])?.slug).toBe('old')
    })
    it('gives null with no book', () => {
        expect(defaultBook([])).toBeNull()
    })
})

describe('scopeBook', () => {
    const books = [MAIN, SECOND]
    it('passes over an archived oldest book', () => {
        expect(scopeBook([OLD, MAIN], { pick: 'first' })?.slug).toBe('main')
        expect(scopeBook([OLD, MAIN], { pick: 'current' })?.slug).toBe('main')
    })
    it('keeps an archived book that is named or was the last book', () => {
        expect(scopeBook([OLD, MAIN], { slug: 'old', pick: 'current' })?.slug).toBe('old')
        expect(scopeBook([OLD, MAIN], { lastSlug: 'old', pick: 'current' })?.slug).toBe('old')
    })
    it('follows the given slug when it is readable', () => {
        expect(scopeBook(books, { slug: 'second', pick: 'current' })?.slug).toBe('second')
    })
    it('falls back to the last book, then the oldest', () => {
        expect(scopeBook(books, { slug: 'gone', lastSlug: 'second', pick: 'current' })?.slug).toBe(
            'second'
        )
        expect(scopeBook(books, { slug: null, lastSlug: 'gone', pick: 'current' })?.slug).toBe(
            'main'
        )
    })
    it('takes the oldest for first', () => {
        expect(scopeBook(books, { slug: 'second', pick: 'first' })?.slug).toBe('main')
    })
    it('gives null with no book', () => {
        expect(scopeBook([], { pick: 'current' })).toBeNull()
    })
})

describe('landingSlug', () => {
    const books = [MAIN, SECOND]
    it('passes over an archived oldest book with no last book', () => {
        expect(landingSlug([OLD, MAIN], undefined)).toBe('main')
        expect(landingSlug([OLD, MAIN], 'gone')).toBe('main')
        expect(landingSlug([OLD, LATE], undefined)).toBe('old')
    })
    it('takes the last book when it is still readable', () => {
        expect(landingSlug(books, 'second')).toBe('second')
    })
    it('falls back to the oldest for an unreadable or missing last book', () => {
        expect(landingSlug(books, 'gone')).toBe('main')
        expect(landingSlug(books, undefined)).toBe('main')
    })
    it('gives null with no book', () => {
        expect(landingSlug([], 'main')).toBeNull()
    })
})
