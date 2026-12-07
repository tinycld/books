import { useLiveQuery } from '@tanstack/react-db'
import { useStore } from '@tinycld/core/lib/pocketbase'

// The book every new Books row is filed under. Until a screen can pick a book there is
// one book per install, so this is the only book the user can read; should there be
// more, the oldest, so the choice is stable. The URL's book replaces this when books
// can be picked.
export function useBookId() {
    const [booksCollection] = useStore('books_books')
    // No limit: an install holds few books, and a limited query fills only after the
    // first render, so a save right after the screen opens would find no book.
    const { data } = useLiveQuery({
        query: query =>
            query
                .from({ book: booksCollection })
                .orderBy(({ book }) => book.created, 'asc')
                .select(({ book }) => ({ id: book.id })),
        queryKey: ['books.current-book'],
    })
    return data?.[0]?.id
}

// The book a write files its rows under. A save that starts before the book is loaded
// fails through the mutation's error path instead of sending a row with no book.
export function requireBookId(bookId: string | undefined) {
    if (!bookId) throw new Error('The books are still loading. Try again in a moment.')
    return bookId
}
