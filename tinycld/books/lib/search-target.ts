import { recordIdForKey } from '../stores/route-key-store'
import { bookRelativePath } from './book-routes'
// Where a federated search hit opens. The server (server/search.go) prefixes
// each row id with its kind; the screens below are the account register, the
// journal entry screen, the transfer screen, the customer screen, the vendor
// screen, the product screen, the invoice screen, the sales receipt screen, the
// credit memo screen (drafts included for the three documents), the refund receipt screen
// (drafts included), the estimate screen, the purchase order screen, the
// bill, expense and vendor credit screens (drafts included), the payment screen (drafts
// included), the bill payment read view, the vendor refund screen (drafts included), the
// write-off page, the deposit screen (drafts included), and the inventory adjustment
// screen (drafts included).
export interface SearchTarget {
    path: string
    id: string
}

// A Map, so a kind that names an inherited object member (`constructor`,
// `__proto__`) finds no path.
const PATHS = new Map([
    ['account', 'accounts/[id]'],
    ['entry', 'entries/[id]'],
    ['transfer', 'transfers/[id]'],
    ['customer', 'customers/[id]'],
    ['vendor', 'vendors/[id]'],
    ['product', 'products/[id]'],
    ['invoice', 'invoices/[id]'],
    ['sales_receipt', 'sales-receipts/[id]'],
    ['credit_memo', 'credit-memos/[id]'],
    ['refund_receipt', 'refund-receipts/[id]'],
    ['estimate', 'estimates/[id]'],
    ['purchase_order', 'purchase-orders/[id]'],
    ['bill', 'bills/[id]'],
    ['expense', 'expenses/[id]'],
    ['vendor_credit', 'vendor-credits/[id]'],
    ['payment', 'payments/[id]'],
    ['bill_payment', 'bill-payments/[id]'],
    ['vendor_refund', 'vendor-refunds/[id]'],
    ['write_off', 'write-offs/[id]'],
    ['deposit', 'deposits/[id]'],
    ['inventory_adjustment', 'inventory-adjustments/[id]'],
])

export function searchTarget(rowId: string): SearchTarget | null {
    const [kind, id] = rowId.split(':')
    const path = PATHS.get(kind)
    if (!path || !id) return null
    return { path, id }
}

// The routes that only show a record: a bill payment and a write-off have no draft, so
// their routes never hold a form.
const READ_ONLY_PATHS = new Set(['bill-payments/[id]', 'write-offs/[id]'])

/**
 * True when `routeName` (a Books stack route name, `bill-payments/[id]`) is a read-only
 * route: its screen holds no input, so Back may step past copies of it (useBackToEntries).
 */
export function isReadOnlyRoute(routeName: string): boolean {
    return READ_ONLY_PATHS.has(routeName)
}

/**
 * True when the target is a read-only route and `pathname` (the full URL path of the screen
 * on top) is that same route for a record: the search then replaces that screen, which
 * holds no input to lose, so the stack never holds two copies of one read view (lesson 15).
 */
export function opensOverSameReadView(target: SearchTarget, pathname: string): boolean {
    if (!READ_ONLY_PATHS.has(target.path)) return false
    const prefix = `/${target.path.replace('[id]', '')}`
    const shown = bookRelativePath(pathname)
    if (!shown.startsWith(prefix)) return false
    const id = shown.slice(prefix.length)
    return id !== '' && !id.includes('/')
}

/**
 * The URL key to open `target` by: when the URL (`pathname`, the full path) already shows
 * that record by its number (`credit-memos/1005` in the book), that number, so the router
 * finds the screen with the same params and opens no second copy of it; else the target's id.
 */
export function shownKeyFor(target: SearchTarget, pathname: string): string {
    const base = target.path.replace('/[id]', '')
    const segment = new RegExp(`^/${base}/([^/]+)/?$`).exec(bookRelativePath(pathname))?.[1]
    if (!segment) return target.id
    return recordIdForKey(target.path, segment) === target.id ? segment : target.id
}
