import { useLiveQuery } from '@tanstack/react-db'
import { log } from '@tinycld/core/lib/logger'
import { stores, useStore } from '@tinycld/core/lib/pocketbase'
import { findCollectionCached } from '@tinycld/core/lib/read-collection-cached'
import { recoverLiveQueries } from '@tinycld/core/lib/recover-live-queries'
import { useEffect } from 'react'
import { reportReadFailure } from '../lib/books-registry-detail'
import { createFailureReporter, type ReadState } from '../lib/readable-books-failure'

const readFailure = createFailureReporter<Restartable>(() => {
    void reportReadFailure(() =>
        findCollectionCached(stores.pkg_registry, row => row.slug === 'books')
    )
})

function readStateOf({ isError, isReady }: { isError: boolean; isReady: boolean }): ReadState {
    if (isError) return 'failed'
    return isReady ? 'ready' : 'loading'
}

interface Restartable {
    cleanup(): Promise<void>
    preload(): Promise<void>
}

// The live queries of every mounted observer of the readable-books read.
const observedQueries = new Set<Restartable>()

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
    // An effect, because it reports to the logger (an external system). The reporter is
    // shared by every observer of this read, so one failure logs once.
    const readState = readStateOf({ isError, isReady })
    useEffect(() => readFailure.observe(collection, readState), [collection, readState])
    // An effect, because it writes the module registry below and the reporter's observers.
    // Each observer owns its live query, and a failed one stays failed until it is restarted.
    useEffect(() => {
        observedQueries.add(collection)
        return () => {
            observedQueries.delete(collection)
            readFailure.forget(collection)
        }
    }, [collection])
    // Every Books URL waits on this read, so a failed one must offer a retry instead of
    // waiting forever on an isReady that never turns true. The Retry button is in a frame
    // that is not the observer which decides what to show, so one press restarts the
    // queries of all observers.
    const retry = () => {
        void recoverLiveQueries({
            queries: [...observedQueries],
            sources: [booksCollection],
            onError: err => log.error('books.books', err),
        })
    }
    return { books: data ?? [], isReady, isError, retry }
}

export type ReadableBook = ReturnType<typeof useReadableBooks>['books'][number]
