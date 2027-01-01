export const BOOK_SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{0,31}$/

// The slug is the first part of every Books URL, so it may not be a name the
// Books routes use.
export const RESERVED_BOOK_SLUGS: ReadonlySet<string> = new Set([
    'accounts',
    'banking',
    'bill-payments',
    'bills',
    'bins',
    'credit-memos',
    'customers',
    'dashboard',
    'deposits',
    'entries',
    'estimates',
    'expenses',
    'history',
    'index',
    'inventory-adjustments',
    'invoices',
    'lists',
    'opening-balances',
    'pay-bills',
    'payments',
    'products',
    'purchase-orders',
    'purchases',
    'reconcile',
    'refund-receipts',
    'reports',
    'sales',
    'sales-receipts',
    'settings',
    'setup',
    'statements',
    'taxes',
    'transfers',
    'vendor-credits',
    'vendor-refunds',
    'vendors',
    'write-offs',
    'new',
    'p',
    'public',
])

export function isUsableSlug(slug: string) {
    return BOOK_SLUG_PATTERN.test(slug) && !RESERVED_BOOK_SLUGS.has(slug)
}

export function slugFromName(name: string) {
    const slug = name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 31)
        .replace(/-+$/g, '')
    return RESERVED_BOOK_SLUGS.has(slug) ? `${slug}-books` : slug
}
