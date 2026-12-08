import { and, eq, inArray } from '@tanstack/db'
import { useLiveQuery } from '@tanstack/react-db'
import { log } from '@tinycld/core/lib/logger'
import { useStore } from '@tinycld/core/lib/pocketbase'
import { recoverLiveQueries } from '@tinycld/core/lib/recover-live-queries'
import { router } from 'expo-router'
import { bookKey, inBook } from '../lib/book-query'
import { EXPENSE_GROUP_TYPES, form1099Controls } from '../lib/form-1099'
import { type LiveRecovery, mergeRecoveries } from '../lib/live-recovery'
import { VENDORS_PATH, vendorPath } from '../lib/vendor-route'
import { useBookId } from './useBook'
import { useBookHref } from './useBookHref'
import { useBooksAccess } from './useBooksAccess'

const NO_RECOVERY: LiveRecovery = { queries: [], sources: [] }

// The accounts a box can be set on; the Settings list summary counts the mapped ones.
export function useExpenseGroupAccounts() {
    const bookId = useBookId()
    const [accountsCollection] = useStore('books_accounts')
    const query = useLiveQuery({
        query: q =>
            q
                .from({ account: accountsCollection })
                .where(({ account }) =>
                    and(
                        inArray(account.type, [...EXPENSE_GROUP_TYPES]),
                        inBook(account.book, bookId)
                    )
                ),
        queryKey: bookKey(bookId, 'books', 'form-1099', 'accounts'),
    })
    const rows: NonNullable<typeof query.data> = query.data ?? []
    const recovery: LiveRecovery = query.isError
        ? { queries: [query.collection], sources: [accountsCollection] }
        : NO_RECOVERY
    return { rows, isReady: query.isReady, isError: query.isError, recovery }
}

function sectionPart(states: { isReady: boolean; isError: boolean }[]) {
    if (states.some(state => state.isError)) return 'error' as const
    if (states.some(state => !state.isReady)) return 'loading' as const
    return 'ready' as const
}

// The settings row is not read here: the settings panel owns that read, keeps its row
// through a later failed read and rebuilds it on its Retry. A read of its own would turn
// the section to its error part then and drop a typed threshold.
export function useForm1099Section() {
    const bookId = useBookId()
    const bookHref = useBookHref()
    const access = useBooksAccess()
    const accounts = useExpenseGroupAccounts()
    const [vendorsCollection] = useStore('books_vendors')
    const vendorsQuery = useLiveQuery({
        query: q =>
            q
                .from({ vendor: vendorsCollection })
                .where(({ vendor }) =>
                    and(eq(vendor.track_1099, true), inBook(vendor.book, bookId))
                )
                .orderBy(({ vendor }) => vendor.display_name, 'asc'),
        queryKey: bookKey(bookId, 'books', 'form-1099', 'vendors'),
    })
    const vendors: NonNullable<typeof vendorsQuery.data> = vendorsQuery.data ?? []
    const vendorsRecovery: LiveRecovery = vendorsQuery.isError
        ? { queries: [vendorsQuery.collection], sources: [vendorsCollection] }
        : NO_RECOVERY

    return {
        part: sectionPart([
            accounts,
            { isReady: vendorsQuery.isReady, isError: vendorsQuery.isError },
        ]),
        accounts: accounts.rows,
        vendors,
        controls: form1099Controls(access),
        // A push from outside the Vendors list: the vendor's own back still lands on the list.
        openVendor: (id: string) => {
            const route = vendorPath(id)
            router.push(bookHref(route.path, route.params))
        },
        openVendors: () => router.push(bookHref(VENDORS_PATH)),
        // One call over every failed query, so a retry rebuilds them together.
        retry: () => {
            void recoverLiveQueries({
                ...mergeRecoveries([accounts.recovery, vendorsRecovery]),
                onError: error => log.error('books.form-1099', error),
            })
        },
    }
}
