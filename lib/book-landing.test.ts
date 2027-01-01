import { describe, expect, test } from 'vitest'
import { bookPathRedirect, landingBook, orderedBooks, switcherGroups } from './book-landing'

const book = (slug: string, set: { sort?: number; archived?: boolean } = {}) => ({
    slug,
    name: slug,
    ...set,
})
const slugs = (books: readonly { slug: string }[]) => books.map(b => b.slug)

describe('the order of the books', () => {
    test('by the sort number, and a book with none comes last, by its name', () => {
        const books = [
            book('zulu'),
            book('second', { sort: 1 }),
            book('alpha'),
            book('main', { sort: 0 }),
        ]
        expect(slugs(orderedBooks(books))).toEqual(['main', 'second', 'alpha', 'zulu'])
    })
})

describe('the book that Books opens', () => {
    const books = [book('old', { archived: true }), book('main'), book('second')]

    test('the last shown one, if the user reads it', () => {
        expect(landingBook(books, 'second')?.slug).toBe('second')
        expect(landingBook(books, 'old')?.slug).toBe('old')
    })

    test('else the first that is not archived', () => {
        expect(landingBook(books, 'gone')?.slug).toBe('main')
        expect(landingBook(books, null)?.slug).toBe('main')
    })

    test('else the first, and none without a book', () => {
        expect(landingBook([book('old', { archived: true })], null)?.slug).toBe('old')
        expect(landingBook([], 'main')).toBeNull()
    })
})

describe('the switcher', () => {
    test('has the archived books in a group of their own', () => {
        const groups = switcherGroups([book('a', { archived: true }), book('b')])
        expect(slugs(groups.open)).toEqual(['b'])
        expect(slugs(groups.archived)).toEqual(['a'])
    })
})

describe('a link with no slug', () => {
    const redirect = (href: string) => bookPathRedirect('/books', href, 'main')

    test('opens the same screen and query in the book', () => {
        expect(redirect('/books/invoices/new?customerId=x')).toBe(
            '/books/main/invoices/new?customerId=x'
        )
        expect(redirect('/books/settings')).toBe('/books/main/settings')
        expect(redirect('/books/settings?a=1')).toBe('/books/main/settings?a=1')
    })

    test('a link with a slug stays', () => {
        expect(redirect('/books/second/dashboard')).toBeNull()
        expect(redirect('/books/no-such-book')).toBeNull()
        expect(redirect('/books')).toBeNull()
        expect(redirect('/other/settings')).toBeNull()
    })
})
