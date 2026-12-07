import { useLiveQuery } from '@tanstack/react-db'
import { useStore } from '@tinycld/core/lib/pocketbase'

// The books the user can read (books_books list rule), oldest first, as the server picks a
// default book (server/request_book.go). The one Books read that spans books: the switcher,
// the landing and BookScope choose among them.
export function useReadableBooks() {
    const [booksCollection] = useStore('books_books')
    const { data, isReady, isError } = useLiveQuery({
        query: query =>
            query
                .from({ book: booksCollection })
                .orderBy(({ book }) => book.created, 'asc')
                .select(({ book }) => ({
                    id: book.id,
                    slug: book.slug,
                    name: book.name,
                    archived: book.archived,
                    sort: book.sort,
                    default_level: book.default_level,
                })),
        queryKey: ['books.readable-books'],
    })
    return { books: data ?? [], isReady, isError }
}

export type ReadableBook = ReturnType<typeof useReadableBooks>['books'][number]
