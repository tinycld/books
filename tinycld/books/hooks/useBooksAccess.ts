import { and, eq } from '@tanstack/db'
import { log } from '@tinycld/core/lib/logger'
import { useStore } from '@tinycld/core/lib/pocketbase'
import { recoverLiveQueries } from '@tinycld/core/lib/recover-live-queries'
import { useMyLiveQuery } from '@tinycld/core/lib/use-my-live-query'
import { accessFromRow, capForArchived } from '../lib/access'
import { bookKey, inBook } from '../lib/book-query'
import type { LiveRecovery } from '../lib/live-recovery'
import { useBook } from './useBook'

// The caller's Books level, from the same books_access view the server rules
// read. Shared because every Books screen gates its writes on it. The book row
// is the first to know of an archive, so its flag caps the level at once.
export function useBooksAccess() {
    const book = useBook()
    return capForArchived(useBooksAccessIn(book.id), book.archived)
}

// The caller's level in a book the caller names; not ready while that book is not known.
export function useBooksAccessIn(bookId: string | undefined) {
    const [accessCollection] = useStore('books_access')
    // An explicit key (useMyLiveQuery adds the user id), so the query's identity is not
    // rebuilt from its IR on every render of every Books screen.
    const { data, isReady, isError, collection } = useMyLiveQuery(
        (query, { userId }) =>
            bookId
                ? query
                      .from({ access: accessCollection })
                      .where(({ access }) =>
                          and(eq(access.user, userId), inBook(access.book, bookId))
                      )
                : null,
        { queryKey: bookKey(bookId ?? '', 'books.access') }
    )
    // books_access is safe as a source since tinycld #379: core cleans only a source in
    // the error state, so the ready source every Books screen reads is never emptied.
    const retry = () => {
        void recoverLiveQueries({
            queries: [collection],
            sources: [accessCollection],
            onError: err => log.error('books.access', err),
        })
    }
    // What a screen with other failed reads merges into its one recovery call.
    const recovery: LiveRecovery = isError
        ? { queries: [collection], sources: [accessCollection] }
        : { queries: [], sources: [] }
    // isError, collection and retry let a screen show an error state and retry the
    // read, instead of waiting forever on an isReady that never turns true.
    return {
        ...accessFromRow(data?.[0], !!bookId && isReady),
        // Admin of every book, whatever this book's level (an archived book caps it).
        isBooksAdmin: !!bookId && isReady && data?.[0]?.is_books_admin === true,
        // Admin of this book even when it is archived: the archive caps `level` (so isAdmin)
        // but keeps is_admin, and the server lets that admin manage the book's members (P16).
        isBookAdmin: !!bookId && isReady && data?.[0]?.is_admin === true,
        isError,
        collection,
        retry,
        recovery,
    }
}
