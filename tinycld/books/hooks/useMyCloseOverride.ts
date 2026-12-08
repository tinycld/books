import { and, eq } from '@tanstack/db'
import { useStore } from '@tinycld/core/lib/pocketbase'
import { useMyLiveQuery } from '@tinycld/core/lib/use-my-live-query'
import { bookKey, inBook } from '../lib/book-query'
import type { LiveRecovery } from '../lib/live-recovery'
import { parseExpiry, splitOverrides } from '../lib/overrides'
import { useBookId } from './useBook'
import { useClockTick } from './useClockTick'

const NO_RECOVERY: LiveRecovery = { queries: [], sources: [] }

// The caller's active override that expires last, if any. A failed read returns `isError`
// and the `recovery` a screen merges into its one recoverLiveQueries call.
export function useMyCloseOverride() {
    const bookId = useBookId()
    const [overridesCollection] = useStore('books_close_overrides')
    const {
        data,
        isReady,
        isError,
        collection: query,
    } = useMyLiveQuery(
        (query, { userId }) =>
            query
                .from({ override: overridesCollection })
                .where(({ override }) =>
                    and(eq(override.user, userId), inBook(override.book, bookId))
                )
                .orderBy(({ override }) => override.expires_at, 'desc'),
        { queryKey: bookKey(bookId, 'books', 'my-close-override') }
    )
    const now = useClockTick((data ?? []).map(row => parseExpiry(row.expires_at)))
    const latest = splitOverrides(data ?? [], new Date(now)).active[0]
    const recovery: LiveRecovery =
        isError && query ? { queries: [query], sources: [overridesCollection] } : NO_RECOVERY
    return {
        override: latest ? { expires_at: latest.expires_at, reason: latest.reason } : undefined,
        isReady,
        isError,
        recovery,
    }
}
