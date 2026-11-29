import { and, eq } from '@tanstack/db'
import { useLiveQuery } from '@tanstack/react-db'
import { log } from '@tinycld/core/lib/logger'
import { useStore } from '@tinycld/core/lib/pocketbase'
import { recoverLiveQueries } from '@tinycld/core/lib/recover-live-queries'
import { lowStockModel } from '../lib/dashboard-figures'
import type { LowStockModel } from '../lib/inventory-reports-fixture'
import { ID_ORDER } from '../lib/list-search'
import { type LiveRecovery, mergeRecoveries } from '../lib/live-recovery'

export type LowStockState = 'loading' | 'error' | 'hidden' | 'ready'

export interface LowStock {
    state: LowStockState
    // Null unless the state is `ready`.
    model: LowStockModel | null
    retry: () => void
}

type QueryState = { isReady: boolean; isError: boolean }

// `hidden` until the Inventory-item read lands and while it finds no active Inventory
// item; a failed read is never `hidden`, so the card shows its error with Retry.
function lowStockState(inventory: QueryState, hasInventory: boolean, low: QueryState) {
    if (inventory.isError || low.isError) return 'error'
    if (!inventory.isReady || !hasInventory) return 'hidden'
    if (!low.isReady) return 'loading'
    return 'ready'
}

/**
 * The Low stock widget's reads (inventory-reports spec §3.5, §4 "Client reads"): the low,
 * active items, and one active Inventory item (a read of one row), which tells whether the
 * book has any. The dashboard screen calls it once and hands the result to the grid, the
 * Customize list and the widget. `retry` restarts the failed reads.
 */
export function useLowStock(): LowStock {
    const [productsCollection] = useStore('books_products')
    const low = useLiveQuery({
        query: q =>
            q
                .from({ product: productsCollection })
                .where(({ product }) =>
                    and(eq(product.low_stock, true), eq(product.inactive, false))
                )
                .select(({ product }) => ({
                    id: product.id,
                    name: product.name,
                    quantity_on_hand: product.quantity_on_hand,
                    reorder_point: product.reorder_point,
                    quantity_on_po: product.quantity_on_po,
                })),
        queryKey: ['books.dashboard.low-stock'],
    })
    const inventory = useLiveQuery({
        query: q =>
            q
                .from({ product: productsCollection })
                .where(({ product }) =>
                    and(eq(product.type, 'inventory'), eq(product.inactive, false))
                )
                .orderBy(({ product }) => product.id, ID_ORDER)
                .limit(1)
                .select(({ product }) => ({ id: product.id })),
        queryKey: ['books.dashboard.low-stock.inventory'],
    })
    const hasInventory = (inventory.data?.length ?? 0) > 0
    const state = lowStockState(inventory, hasInventory, low)
    const model = state === 'ready' ? lowStockModel(low.data ?? []) : null

    const recoveryOf = (query: typeof low | typeof inventory): LiveRecovery =>
        query.isError
            ? { queries: [query.collection], sources: [productsCollection] }
            : { queries: [], sources: [] }
    const retry = () => {
        void recoverLiveQueries({
            ...mergeRecoveries([recoveryOf(low), recoveryOf(inventory)]),
            onError: err => log.error('books.dashboard.low-stock', err),
        })
    }

    return { state, model, retry }
}
