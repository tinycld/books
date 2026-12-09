import { SECOND_BOOK } from '~/tinycld/books/lib/second-book-fixture'

// The e2e database's first book; migration 2100000053 names it "main" because the seed
// sets no business name before it runs.
export const BOOK_SLUG = 'main'

// The second book, which the test seed adds last (lib/second-book-fixture.ts).
export const SECOND_SLUG = SECOND_BOOK.slug

// An app path inside the e2e book, e.g. booksPath('invoices/new') for the new invoice form.
// Named apart from the client's `bookPath(slug, rest)`, which builds a path without `/a`.
export function booksPath(rest: string): string {
    return `/a/books/${BOOK_SLUG}/${rest}`
}

// A URL pattern inside the e2e book; `restPattern` is regex source.
export function bookUrl(restPattern: string, flags?: string): RegExp {
    return new RegExp(`/a/books/${BOOK_SLUG}/${restPattern}`, flags)
}

// An app path inside the second book, as booksPath is for the first.
export function secondBooksPath(rest: string): string {
    return `/a/books/${SECOND_SLUG}/${rest}`
}

// A URL pattern inside the second book, as bookUrl is for the first.
export function secondBookUrl(restPattern: string, flags?: string): RegExp {
    return new RegExp(`/a/books/${SECOND_SLUG}/${restPattern}`, flags)
}

// The book a Books records read names in its filter (`book = "<id>"`, as pbtsdb writes
// the client's inBook term). The e2e book's id is made by its migration, so no spec knows
// it ahead.
function bookOfRead(url: string): string {
    const filter = new URL(url).searchParams.get('filter') ?? ''
    const book = /\bbook = "([a-z0-9]+)"/.exec(filter)?.[1]
    if (!book) throw new Error(`the read names no book: ${filter}`)
    return book
}

// Faked rows filed under the book the read names: the client keeps only the current
// book's rows of an answer.
export function inReadBook<T extends object>(url: string, rows: readonly T[]) {
    const book = bookOfRead(url)
    return rows.map(row => ({ ...row, book }))
}
