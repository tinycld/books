// The e2e database has one book; migration 2100000053 names it "main" because the seed
// sets no business name before it runs.
export const BOOK_SLUG = 'main'

// An app path inside the e2e book, e.g. booksPath('invoices/new') for the new invoice form.
// Named apart from the client's `bookPath(slug, rest)`, which builds a path without `/a`.
export function booksPath(rest: string): string {
    return `/a/books/${BOOK_SLUG}/${rest}`
}

// A URL pattern inside the e2e book; `restPattern` is regex source.
export function bookUrl(restPattern: string, flags?: string): RegExp {
    return new RegExp(`/a/books/${BOOK_SLUG}/${restPattern}`, flags)
}
