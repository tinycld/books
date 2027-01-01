import { usePackage } from '@ferrobase/client/react'
import { eq } from '@tanstack/db'
import { log } from '@tinycld/core/client/lib/logger'
import { useMyLiveQuery } from '@tinycld/core/client/lib/use-my-live-query'
import { use } from 'react'
import { reloadCrashed } from '../lib/reload-crashed'
import schema from '../schema'
import { BookContext, useBook } from './use-book'

/** The own rows of `book_access`: the server writes one for each book that the user reads. For what the app shows only. */
export function useOwnAccess() {
    const access = usePackage('books').collection(schema.book_access)
    const { data, isLoading, isLoadingError, isCrashed, collection } = useMyLiveQuery(
        (q, { userId }) => q.from({ row: access }).where(({ row }) => eq(row.user, userId)),
        { queryKey: ['books-own-access'] }
    )
    const rows = data ?? []
    return {
        // With a failed read, no rows does not mean no access
        isError: isLoadingError || isCrashed,
        retry: () => {
            reloadCrashed(access, collection).catch(error => log.error('books.own-access', error))
        },
        rows,
        isBooksAdmin: rows.some(row => row.is_books_admin),
        isAdminOf: (book: string) => rows.some(row => row.book === book && row.is_admin),
        isLoading,
    }
}

export function useBookAccess() {
    const { id, isArchived } = useBook()
    const { rows, isBooksAdmin, isLoading, isError, retry } = useOwnAccess()
    const row = rows.find(found => found.book === id)
    return {
        isError,
        retry,
        canWrite: row?.can_write === true && !isArchived,
        isAdmin: row?.is_admin === true,
        isBooksAdmin,
        isLoading,
    }
}

/** Whether the shown book has a screen of settings for the user. Also outside a book, where it is false. */
export function useHasBookSettings() {
    const book = use(BookContext)
    const { isBooksAdmin, isAdminOf } = useOwnAccess()
    return isBooksAdmin || (book !== null && isAdminOf(book.id))
}
