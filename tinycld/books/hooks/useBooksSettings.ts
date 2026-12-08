import { useLiveQuery } from '@tanstack/react-db'
import { log } from '@tinycld/core/lib/logger'
import { useStore } from '@tinycld/core/lib/pocketbase'
import { recoverLiveQueries } from '@tinycld/core/lib/recover-live-queries'
import { bookKey, inBook } from '../lib/book-query'
import { useBookId } from './useBook'

export function useBooksSettings() {
    return useBooksSettingsIn(useBookId())
}

// The settings row of a book the caller names; no read while that book is not known.
export function useBooksSettingsIn(bookId: string | undefined) {
    const [settingsCollection] = useStore('books_settings')
    const settingsQuery = useLiveQuery({
        query: query =>
            bookId
                ? query
                      .from({ settings: settingsCollection })
                      .where(({ settings }) => inBook(settings.book, bookId))
                : null,
        queryKey: bookKey(bookId ?? '', 'books', 'settings'),
    })

    const retryLoad = () => {
        void recoverLiveQueries({
            queries: [settingsQuery.collection],
            sources: [settingsCollection],
            onError: error => log.error('books.settings', error),
        })
    }

    const settings = settingsQuery.data?.[0]
    // A disabled read (no book yet) is not a loaded book with no settings row.
    const isReady = !!bookId && settingsQuery.isReady
    // What a screen with other failed reads merges into its one recovery call. A ready read
    // with no row is reloaded too: the settings screens show it as an error with Retry.
    const needsReload = settingsQuery.isError || (isReady && !settings)
    const recovery = needsReload
        ? { queries: [settingsQuery.collection], sources: [settingsCollection] }
        : { queries: [], sources: [] }

    return {
        settings,
        isReady,
        hasLoadError: settingsQuery.isError,
        retryLoad,
        recovery,
    }
}
