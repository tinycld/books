import { usePackage } from '@ferrobase/client/react'
import { useLiveQuery } from '@tanstack/react-db'
import { log } from '@tinycld/core/client/lib/logger'
import { orderedBooks } from '../lib/book-landing'
import { reloadCrashed } from '../lib/reload-crashed'
import schema from '../schema'

/** Each book that the user reads, in the order of the switcher. */
export function useBooks() {
    const books = usePackage('books').collection(schema.books)
    const { data, isReady, isLoadingError, isCrashed, collection } = useLiveQuery({
        queryKey: ['books'],
        query: q => q.from({ book: books }),
    })
    return {
        books: orderedBooks(data ?? []),
        isReady,
        isError: isLoadingError || isCrashed,
        retry: () => {
            reloadCrashed(books, collection).catch(error => log.error('books.list', error))
        },
    }
}

export type Book = ReturnType<typeof useBooks>['books'][number]
