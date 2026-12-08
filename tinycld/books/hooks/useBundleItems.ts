import { and, eq } from '@tanstack/db'
import { useLiveQuery } from '@tanstack/react-db'
import { useStore } from '@tinycld/core/lib/pocketbase'
import { bookKey, inBook } from '../lib/book-query'
import type { BundleItemRow } from '../lib/bundle-items'
import { useBookId } from './useBook'

/** The item rows of bundle `bundleId` in row order; none, and never ready, for ''. */
export function useBundleItems(bundleId: string): { rows: BundleItemRow[]; isReady: boolean } {
    const bookId = useBookId()
    const [itemsCollection] = useStore('books_bundle_items')
    const { data, isReady } = useLiveQuery({
        queryKey: bookKey(bookId, 'books.products.bundle-items', bundleId),
        query: query =>
            bundleId
                ? query
                      .from({ item: itemsCollection })
                      .where(({ item }) =>
                          and(eq(item.bundle, bundleId), inBook(item.book, bookId))
                      )
                      .orderBy(({ item }) => item.position)
                : null,
    })
    return { rows: bundleId ? (data ?? []) : [], isReady: bundleId !== '' && isReady }
}
