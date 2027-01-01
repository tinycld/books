import { describe, expect, test } from 'vitest'
import { bookPathRedirect, landingBook, orderedBooks, switcherGroups } from './book-landing'

const book = (
    slug: string,
    set: { id?: string; name?: string; sort?: number; archived?: boolean } = {}
) => ({
    id: slug,
    slug,
    name: slug,
    ...set,
})
const slugs = (books: readonly { slug: string }[]) => books.map(b => b.slug)

describe('the order of the books', () => {
    test('by the sort number, then by the id: an older book comes first', () => {
        const books = [
            book('late', { id: '3', sort: 2 }),
            book('second', { id: '2', sort: 1, name: 'a' }),
            book('main', { id: '1', sort: 1, name: 'z' }),
        ]
        expect(slugs(orderedBooks(books))).toEqual(['main', 'second', 'late'])
    })

    test('the switcher orders by the sort number, then by the name', () => {
        const books = [
            book('main', { sort: 1, name: 'z' }),
            book('second', { sort: 1, name: 'a' }),
            book('old', { sort: 0, archived: true }),
        ]
        const { open, archived } = switcherGroups(books)
        expect(slugs(open)).toEqual(['second', 'main'])
        expect(slugs(archived)).toEqual(['old'])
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
