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

// The build decides where Books is, so the function gets the start of Books
describe.each(['/books', '/a/books'])('a link with no slug below %s', home => {
    const redirect = (rest: string) => bookPathRedirect(home, `${home}${rest}`, 'main')

    test('opens the same screen and query in the book', () => {
        expect(redirect('/invoices/new?customerId=x')).toBe(
            `${home}/main/invoices/new?customerId=x`
        )
        expect(redirect('/settings')).toBe(`${home}/main/settings`)
        expect(redirect('/settings?a=1')).toBe(`${home}/main/settings?a=1`)
    })

    test('a link with a slug stays', () => {
        expect(redirect('/second/dashboard')).toBeNull()
        expect(redirect('/no-such-book')).toBeNull()
        expect(redirect('')).toBeNull()
        expect(bookPathRedirect(home, '/other/settings', 'main')).toBeNull()
    })
})
