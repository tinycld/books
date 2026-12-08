import { useLiveQuery } from '@tanstack/react-db'
import { useStore } from '@tinycld/core/lib/pocketbase'
import { bookKey, inBook } from '../lib/book-query'
import { useBookId } from './useBook'

// `undefined` until the settings row has loaded, so a caller never treats a
// slow load as "setup not done".
export function useSetupCompleted(): boolean | undefined {
    return useSetupCompletedIn(useBookId())
}

// The same for a book the caller names; `undefined` while that book is not known.
export function useSetupCompletedIn(bookId: string | undefined): boolean | undefined {
    const [settingsCollection] = useStore('books_settings')
    // An explicit key, so the query's identity is not rebuilt from its IR on every render.
    const { data, isReady } = useLiveQuery({
        queryKey: bookKey(bookId ?? '', 'books.setup-completed.settings'),
        query: query =>
            bookId
                ? query
                      .from({ settings: settingsCollection })
                      .where(({ settings }) => inBook(settings.book, bookId))
                : null,
    })
    if (!bookId || !isReady) return undefined
    return !!data?.[0]?.setup_completed
}
