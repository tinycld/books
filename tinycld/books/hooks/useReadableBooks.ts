import { useLiveQuery } from '@tanstack/react-db'
import { log } from '@tinycld/core/lib/logger'
import { useStore } from '@tinycld/core/lib/pocketbase'
import { recoverLiveQueries } from '@tinycld/core/lib/recover-live-queries'

// The books the user can read (books_books list rule), oldest first, as the server picks a
// default book (server/request_book.go). The one Books read that spans books: the switcher,
// the landing and BookScope choose among them.
export function useReadableBooks() {
    const [booksCollection] = useStore('books_books')
    const { data, isReady, isError, collection } = useLiveQuery({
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
    // Every Books URL waits on this read, so a failed one must offer a retry instead of
    // waiting forever on an isReady that never turns true.
    const retry = () => {
        void recoverLiveQueries({
            queries: [collection],
            sources: [booksCollection],
            onError: err => log.error('books.books', err),
        })
    }
    return { books: data ?? [], isReady, isError, retry }
}

export type ReadableBook = ReturnType<typeof useReadableBooks>['books'][number]
