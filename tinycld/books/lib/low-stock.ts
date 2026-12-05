// The Low stock widget's row and model types, its row limit and its texts. Types only
// are imported: the fixtures and the plain-Node seed read this module too.

import type { BooksProducts } from '../types'

// The columns the widget's live query reads of a low, active item.
export type LowStockRow = Pick<
    BooksProducts,
    'id' | 'name' | 'quantity_on_hand' | 'reorder_point' | 'quantity_on_po'
>

export const LOW_STOCK_ROW_LIMIT = 5

// What `lowStockModel(rows)` (lib/dashboard-figures.ts, a later checkpoint) gives: the
// count, the rows furthest below their reorder point first (on hand − reorder point, lowest
// first; then name), cut to 5, and how many are left.
export interface LowStockModel {
    count: number
    rows: LowStockRow[]
    moreCount: number
}

export const LOW_STOCK_TEXTS = {
    title: 'Low stock',
    figureOne: 'item at or below its reorder point',
    figureMany: 'items at or below their reorder point',
    noneLow: 'No items are low on stock.',
    reportLink: 'Stock Status report',
    listLink: 'View low stock items',
    customizeNote: 'Shows when you have Inventory items.',
    // The words of a row and of the more row; `dashboard-figures.ts` puts the numbers in.
    moreOne: 'more item',
    moreMany: 'more items',
    onHand: 'on hand',
    reorderAt: 'Reorder at',
    onPo: 'on PO',
} as const
