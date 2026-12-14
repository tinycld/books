import { carryIntoOverlays } from '@tinycld/core/ui/overlay/carried-contexts'
import { createContext, type ReactNode, use } from 'react'
import type { ReadableBook } from './useReadableBooks'

// From the readable-books row, so a schema change reaches the book the screens work in.
export type CurrentBook = Pick<ReadableBook, 'id' | 'slug' | 'name' | 'archived' | 'default_level'>

const BookContext = createContext<CurrentBook | null>(null)
// A dialog or a phone sheet drawn on native reads the book of the screen that opened it.
carryIntoOverlays(BookContext)

// The book the screens below work in: the URL's book under screens/[bookSlug], or the
// one BookScope picks for a surface outside the book routes.
export function BookProvider({ book, children }: { book: CurrentBook; children: ReactNode }) {
    return <BookContext value={book}>{children}</BookContext>
}

export function useOptionalBook() {
    return use(BookContext)
}

export function useBook() {
    const book = use(BookContext)
    if (!book) throw new Error('A Books screen rendered outside a book')
    return book
}

// The book every new Books row is filed under.
export function useBookId() {
    return useBook().id
}

// The book a write files its rows under. A save that starts before the book is loaded
// fails through the mutation's error path instead of sending a row with no book.
export function requireBookId(bookId: string | undefined) {
    if (!bookId) throw new Error('The books are still loading. Try again in a moment.')
    return bookId
}
