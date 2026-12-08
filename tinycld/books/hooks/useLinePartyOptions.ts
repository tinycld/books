import { and, eq } from '@tanstack/db'
import { useLiveQuery } from '@tanstack/react-db'
import { log } from '@tinycld/core/lib/logger'
import { useStore } from '@tinycld/core/lib/pocketbase'
import { recoverLiveQueries } from '@tinycld/core/lib/recover-live-queries'
import { bookKey, inBook } from '../lib/book-query'
import { PICKER_LIMIT } from '../lib/customer-tree'
import { linePartyOptions, type StoredLineParty } from '../lib/line-party-options'
import { type LiveRecovery, mergeRecoveries } from '../lib/live-recovery'
import { useBookId } from './useBook'

const NO_RECOVERY: LiveRecovery = { queries: [], sources: [] }

/**
 * The Name picker's options: active customers and active vendors, each by display name,
 * searched on the client (`linePartyOptions`). The queries run only while `isEnabled` is
 * true: the Name picker of an entry line passes its open state, the bank Payee picker
 * keeps them on from its first open (useBankCategorize `usePayeeRead`). The server limit
 * applies only while not searching: a limit pushed during a search would cut matches
 * before the filter sees them (the CustomerPicker pattern). `stored` is the party a line
 * held when its picker mounted, listed once even when it is no longer active (PartyPicker).
 */
export function useLinePartyOptions(term: string, isEnabled: boolean, stored?: StoredLineParty) {
    const bookId = useBookId()
    const [customersCollection, vendorsCollection] = useStore('books_customers', 'books_vendors')
    const isSearching = term.trim() !== ''
    const customersQuery = useLiveQuery({
        query: q => {
            if (!isEnabled) return null
            const base = q
                .from({ c: customersCollection })
                .where(({ c }) => and(eq(c.inactive, false), inBook(c.book, bookId)))
                .orderBy(({ c }) => c.display_name)
                .select(({ c }) => ({ id: c.id, display_name: c.display_name, code: c.code }))
            return isSearching ? base : base.limit(PICKER_LIMIT)
        },
        queryKey: bookKey(bookId, 'books.line-party.customers', isEnabled, isSearching),
    })
    const vendorsQuery = useLiveQuery({
        query: q => {
            if (!isEnabled) return null
            const base = q
                .from({ v: vendorsCollection })
                .where(({ v }) => and(eq(v.inactive, false), inBook(v.book, bookId)))
                .orderBy(({ v }) => v.display_name)
                .select(({ v }) => ({ id: v.id, display_name: v.display_name, code: v.code }))
            return isSearching ? base : base.limit(PICKER_LIMIT)
        },
        queryKey: bookKey(bookId, 'books.line-party.vendors', isEnabled, isSearching),
    })

    const loadFailed = customersQuery.isError || vendorsQuery.isError
    const isLoading =
        isEnabled && !loadFailed && (customersQuery.isLoading || vendorsQuery.isLoading)
    const options = linePartyOptions({
        customers: customersQuery.data ?? [],
        vendors: vendorsQuery.data ?? [],
        term,
        stored,
    })

    // Each part is non-empty only when its own query failed, so a retry restarts only the
    // failed read.
    const customersRecovery: LiveRecovery = customersQuery.isError
        ? { queries: [customersQuery.collection], sources: [customersCollection] }
        : NO_RECOVERY
    const vendorsRecovery: LiveRecovery = vendorsQuery.isError
        ? { queries: [vendorsQuery.collection], sources: [vendorsCollection] }
        : NO_RECOVERY
    const retry = () => {
        void recoverLiveQueries({
            ...mergeRecoveries([customersRecovery, vendorsRecovery]),
            onError: err => log.error('books.line-party', err),
        })
    }

    return { options, isLoading, loadFailed, retry }
}
