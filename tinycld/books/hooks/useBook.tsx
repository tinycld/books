import { createContext, type ReactNode, use } from 'react'

export type CurrentBook = {
    id: string
    slug: string
    name: string
    archived: boolean
    default_level: 'none' | 'read_only' | 'bookkeeper'
}

const BookContext = createContext<CurrentBook | null>(null)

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
