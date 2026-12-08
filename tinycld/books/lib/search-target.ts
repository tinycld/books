import { recordIdForKey } from '../stores/route-key-store'
import { bookRelativePath, bookSlugFromPathname } from './book-routes'

// Where a federated search hit opens. The server (server/search.go) prefixes
// each row id with its kind; the screens below are the account register, the
// journal entry screen, the transfer screen, the customer screen, the vendor
// screen, the product screen, the invoice screen, the sales receipt screen, the
// credit memo screen (drafts included for the three documents), the refund receipt screen
// (drafts included), the estimate screen, the purchase order screen, the
// bill, expense and vendor credit screens (drafts included), the payment screen (drafts
// included), the bill payment read view, the vendor refund screen (drafts included), the
// write-off page, the deposit screen (drafts included), and the inventory adjustment
// screen (drafts included). The server also puts the hit's book slug in `fields.book`, and
// the hit opens in that book (Q62).
export interface RecordTarget {
    path: string
    id: string
}

export interface SearchTarget extends RecordTarget {
    slug: string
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

// The book-relative screen of a hit, for a hit with no book to open it in.
export function recordTarget(rowId: string): RecordTarget | null {
    const [kind, id] = rowId.split(':')
    const path = PATHS.get(kind)
    if (!path || !id) return null
    return { path, id }
}

// `currentSlug` is the book of the screen on top, the fallback for a hit with no book field.
export function searchTarget(
    row: { id: string; fields?: Record<string, string | number | boolean> },
    currentSlug: string | null
): SearchTarget | null {
    const record = recordTarget(row.id)
    const book = row.fields?.book
    const slug = typeof book === 'string' && book !== '' ? book : currentSlug
    if (!record || !slug) return null
    return { slug, ...record }
}

// The notice a book entered from a search hit shows, when the hit took the person out of
// the book they were in: the palette lists hits of every book they can read. Only the book
// the hit named shows it.
export function crossBookNotice(input: {
    searchTargetSlug: string | null
    previousId: string | null
    book: { id: string; slug: string; name: string }
}): string | null {
    const { searchTargetSlug, previousId, book } = input
    if (searchTargetSlug !== book.slug || !previousId || previousId === book.id) return null
    return `Opened in ${book.name}`
}

// Both read-view checks below compare the URL's screen, so they hold only in the book the
// URL shows: a record of another book is never on screen here.
function isInShownBook(target: SearchTarget, pathname: string): boolean {
    return bookSlugFromPathname(pathname) === target.slug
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
    if (!READ_ONLY_PATHS.has(target.path) || !isInShownBook(target, pathname)) return false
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
    if (!isInShownBook(target, pathname)) return target.id
    const base = target.path.replace('/[id]', '')
    const segment = new RegExp(`^/${base}/([^/]+)/?$`).exec(bookRelativePath(pathname))?.[1]
    if (!segment) return target.id
    return recordIdForKey(target.path, segment) === target.id ? segment : target.id
}
