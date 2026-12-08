import { eq, type Ref } from '@tanstack/db'

// The ref a `where` callback gives for a row's `book` field. @tanstack/db does not export
// eq's operand type, so it is taken from the exported Ref type.
type BookRef = Ref<{ book: string }>['book']

// Every Books query names its book in its filter and in its key. The filter keeps the other
// book's rows out of the result (TanStack DB evaluates `where` locally, over a store that can
// hold both books' rows); the key gives the query a new identity when the book changes
// (an explicit queryKey fixes the identity, useLiveQuery.js:203-210).
export function inBook(bookField: BookRef, bookId: string) {
    return eq(bookField, bookId)
}

export function bookKey(bookId: string, ...key: readonly unknown[]): unknown[] {
    return [...key, { book: bookId }]
}
