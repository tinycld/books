import { and, eq } from '@tanstack/db'
import { useLiveQuery } from '@tanstack/react-db'
import { log } from '@tinycld/core/lib/logger'
import { useStore } from '@tinycld/core/lib/pocketbase'
import { recoverLiveQueries } from '@tinycld/core/lib/recover-live-queries'
import { materialize } from 'pbtsdb'
import { bookKey, inBook } from '../lib/book-query'
import { PICKER_LIMIT } from '../lib/customer-tree'
import { documentCustomerOptions } from '../lib/document-fills'
import { SORT_KEY_ORDER } from '../lib/list-search'
import { useBookId } from './useBook'

/**
 * A sales document's Customer picker options: active customers in tree order (sort_key:
 * each customer followed by its sub-customers), a sub-customer labelled "Parent: Child"
 * from its materialized parent, searched on the client on that label
 * (`documentCustomerOptions`). The query runs only while the picker is open. The server
 * limit applies only while not searching: a limit pushed during a search would cut
 * matches before the filter sees them (the useLinePartyOptions pattern).
 */
export function useDocumentCustomerOptions(term: string, isOpen: boolean) {
    const bookId = useBookId()
    const [customersCollection] = useStore('books_customers')
    const isSearching = term.trim() !== ''
    const query = useLiveQuery({
        query: q => {
            if (!isOpen) return null
            const base = q
                .from({ c: customersCollection })
                .where(({ c }) => and(eq(c.inactive, false), inBook(c.book, bookId)))
                .orderBy(({ c }) => c.sort_key, SORT_KEY_ORDER)
                .select(({ c }) => ({
                    id: c.id,
                    display_name: c.display_name,
                    code: c.code,
                    parentRow: materialize(
                        q
                            .from({ parent: customersCollection })
                            .where(({ parent }) =>
                                and(eq(parent.id, c.parent), inBook(parent.book, bookId))
                            )
                            .findOne()
                    ),
                }))
            return isSearching ? base : base.limit(PICKER_LIMIT)
        },
        queryKey: bookKey(bookId, 'books.document.customers', isOpen, isSearching),
    })
    const loadFailed = query.isError
    const isLoading = isOpen && !loadFailed && query.isLoading
    const customers = (query.data ?? []).map(row => ({
        id: row.id,
        display_name: row.display_name,
        code: row.code,
        parentName: row.parentRow?.display_name,
    }))
    const options = documentCustomerOptions({ customers, term })
    const retry = () => {
        void recoverLiveQueries({
            queries: [query.collection],
            sources: [customersCollection],
            onError: err => log.error('books.document.customers', err),
        })
    }
    return { options, isLoading, loadFailed, retry }
}
