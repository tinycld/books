import { describe, expect, it } from 'vitest'
import {
    crossBookNotice,
    isReadOnlyRoute,
    opensOverSameReadView,
    recordTarget,
    searchTarget,
    shownKeyFor,
} from '../tinycld/books/lib/search-target'

// Write-off spec §3.5: the write-off page has no form, so Back steps past write-off pages
// of the same route right below it, as it does for bill payments.
describe('isReadOnlyRoute', () => {
    it('is true for the write-off page', () => {
        expect(isReadOnlyRoute('write-offs/[id]')).toBe(true)
    })
})

describe('searchTarget', () => {
    it('routes an account hit to its register', () => {
        expect(searchTarget({ id: 'account:abc123' }, 'main')).toEqual({
            slug: 'main',
            path: 'accounts/[id]',
            id: 'abc123',
        })
    })

    it('routes a journal entry hit to the entry screen', () => {
        expect(searchTarget({ id: 'entry:xyz789' }, 'main')).toEqual({
            slug: 'main',
            path: 'entries/[id]',
            id: 'xyz789',
        })
    })

    it('routes a customer hit to the customer', () => {
        expect(searchTarget({ id: 'customer:abc123' }, 'main')).toEqual({
            slug: 'main',
            path: 'customers/[id]',
            id: 'abc123',
        })
    })

    it('routes a vendor hit to the vendor', () => {
        expect(searchTarget({ id: 'vendor:abc123' }, 'main')).toEqual({
            slug: 'main',
            path: 'vendors/[id]',
            id: 'abc123',
        })
    })

    it('routes a product hit to the product', () => {
        expect(searchTarget({ id: 'product:abc123' }, 'main')).toEqual({
            slug: 'main',
            path: 'products/[id]',
            id: 'abc123',
        })
    })

    it('routes a transfer hit to the transfer screen', () => {
        expect(searchTarget({ id: 'transfer:abc' }, 'main')).toEqual({
            slug: 'main',
            path: 'transfers/[id]',
            id: 'abc',
        })
    })

    it('routes an invoice hit to the invoice screen', () => {
        expect(searchTarget({ id: 'invoice:abc' }, 'main')).toEqual({
            slug: 'main',
            path: 'invoices/[id]',
            id: 'abc',
        })
    })

    it('routes a sales receipt hit to the sales receipt screen', () => {
        expect(searchTarget({ id: 'sales_receipt:abc' }, 'main')).toEqual({
            slug: 'main',
            path: 'sales-receipts/[id]',
            id: 'abc',
        })
    })

    it('routes a credit memo hit to the credit memo screen', () => {
        expect(searchTarget({ id: 'credit_memo:abc' }, 'main')).toEqual({
            slug: 'main',
            path: 'credit-memos/[id]',
            id: 'abc',
        })
    })

    // Refund receipt spec §3.13: a refund receipt hit (kind refund_receipt) opens the refund.
    it('routes a refund receipt hit to the refund receipt screen', () => {
        expect(searchTarget({ id: 'refund_receipt:abc' }, 'main')).toEqual({
            slug: 'main',
            path: 'refund-receipts/[id]',
            id: 'abc',
        })
        expect(searchTarget({ id: 'refund_receipt:' }, 'main')).toBeNull()
    })

    it('routes an estimate hit to the estimate screen', () => {
        expect(searchTarget({ id: 'estimate:abc' }, 'main')).toEqual({
            slug: 'main',
            path: 'estimates/[id]',
            id: 'abc',
        })
    })

    // Purchase order spec §3.9: a purchase order hit (kind purchase_order) opens the order.
    it('routes a purchase order hit to the purchase order screen', () => {
        expect(searchTarget({ id: 'purchase_order:abc' }, 'main')).toEqual({
            slug: 'main',
            path: 'purchase-orders/[id]',
            id: 'abc',
        })
        expect(searchTarget({ id: 'purchase_order:' }, 'main')).toBeNull()
    })

    it('routes a bill hit to the bill screen', () => {
        expect(searchTarget({ id: 'bill:abc' }, 'main')).toEqual({
            slug: 'main',
            path: 'bills/[id]',
            id: 'abc',
        })
        expect(searchTarget({ id: 'bill:' }, 'main')).toBeNull()
    })

    // Expense form spec §3.11: an expense hit (kind expense) opens the expense.
    it('routes an expense hit to the expense screen', () => {
        expect(searchTarget({ id: 'expense:abc' }, 'main')).toEqual({
            slug: 'main',
            path: 'expenses/[id]',
            id: 'abc',
        })
        expect(searchTarget({ id: 'expense:' }, 'main')).toBeNull()
    })

    // Vendor credit spec §3.12: a vendor credit hit (kind vendor_credit) opens the credit.
    it('routes a vendor credit hit to the vendor credit screen', () => {
        expect(searchTarget({ id: 'vendor_credit:abc' }, 'main')).toEqual({
            slug: 'main',
            path: 'vendor-credits/[id]',
            id: 'abc',
        })
        expect(searchTarget({ id: 'vendor_credit:' }, 'main')).toBeNull()
    })

    // Vendor refund spec §3.11: a vendor refund hit (kind vendor_refund) opens the refund.
    it('routes a vendor refund hit to the vendor refund screen', () => {
        expect(searchTarget({ id: 'vendor_refund:abc' }, 'main')).toEqual({
            slug: 'main',
            path: 'vendor-refunds/[id]',
            id: 'abc',
        })
        expect(searchTarget({ id: 'vendor_refund:' }, 'main')).toBeNull()
    })

    // Write-off spec §4.3: a write-off hit (kind write_off) opens the write-off.
    it('routes a write-off hit to the write-off screen', () => {
        expect(searchTarget({ id: 'write_off:abc' }, 'main')).toEqual({
            slug: 'main',
            path: 'write-offs/[id]',
            id: 'abc',
        })
        expect(searchTarget({ id: 'write_off:' }, 'main')).toBeNull()
    })

    // Bank deposit spec §3.7: a deposit hit (kind deposit) opens the deposit.
    it('routes a deposit hit to the deposit screen', () => {
        expect(searchTarget({ id: 'deposit:abc' }, 'main')).toEqual({
            slug: 'main',
            path: 'deposits/[id]',
            id: 'abc',
        })
        expect(searchTarget({ id: 'deposit:' }, 'main')).toBeNull()
    })

    // Inventory-adjust spec §3.5: an adjustment hit (kind inventory_adjustment) opens the
    // adjustment.
    it('routes an inventory adjustment hit to the adjustment screen', () => {
        expect(searchTarget({ id: 'inventory_adjustment:abc' }, 'main')).toEqual({
            slug: 'main',
            path: 'inventory-adjustments/[id]',
            id: 'abc',
        })
        expect(searchTarget({ id: 'inventory_adjustment:' }, 'main')).toBeNull()
    })

    // Receive payment spec §3.9: a payment hit (kind payment) opens the payment.
    it('routes a payment hit to the payment screen', () => {
        expect(searchTarget({ id: 'payment:abc' }, 'main')).toEqual({
            slug: 'main',
            path: 'payments/[id]',
            id: 'abc',
        })
        expect(searchTarget({ id: 'payment:' }, 'main')).toBeNull()
    })

    // Pay-bills spec §3.11: a bill payment hit (kind bill_payment) opens the bill payment.
    it('routes a bill payment hit to the bill payment read view', () => {
        expect(searchTarget({ id: 'bill_payment:abc' }, 'main')).toEqual({
            slug: 'main',
            path: 'bill-payments/[id]',
            id: 'abc',
        })
        expect(searchTarget({ id: 'bill_payment:' }, 'main')).toBeNull()
    })

    it('ignores an id it does not know', () => {
        expect(searchTarget({ id: 'quote:1' }, 'main')).toBeNull()
        expect(searchTarget({ id: 'invoice:' }, 'main')).toBeNull()
        expect(searchTarget({ id: 'account:' }, 'main')).toBeNull()
        expect(searchTarget({ id: 'entry:' }, 'main')).toBeNull()
        expect(searchTarget({ id: 'customer:' }, 'main')).toBeNull()
        expect(searchTarget({ id: 'vendor:' }, 'main')).toBeNull()
        expect(searchTarget({ id: 'plain' }, 'main')).toBeNull()
    })

    it('ignores a kind that names an inherited object member', () => {
        expect(searchTarget({ id: 'constructor:x' }, 'main')).toBeNull()
        expect(searchTarget({ id: 'toString:x' }, 'main')).toBeNull()
        expect(searchTarget({ id: '__proto__:x' }, 'main')).toBeNull()
    })

    // Phase 3 (Q62): the server puts each hit's book slug in `fields.book`, so a hit of
    // another book opens in that book, not in the one on screen.
    it('opens a hit in its own book', () => {
        expect(searchTarget({ id: 'invoice:inv1', fields: { book: 'second' } }, 'main')).toEqual({
            slug: 'second',
            path: 'invoices/[id]',
            id: 'inv1',
        })
    })

    it('falls back to the current book without a book field', () => {
        expect(searchTarget({ id: 'invoice:inv1' }, 'main')?.slug).toBe('main')
    })

    it('has no target without a book field and outside a book', () => {
        expect(searchTarget({ id: 'invoice:inv1' }, null)).toBeNull()
        expect(searchTarget({ id: 'invoice:inv1', fields: { book: 3 } }, null)).toBeNull()
    })
})

describe('recordTarget', () => {
    it('gives the book-relative screen of a hit, with no book', () => {
        expect(recordTarget('invoice:inv1')).toEqual({ path: 'invoices/[id]', id: 'inv1' })
        expect(recordTarget('quote:1')).toBeNull()
    })
})

describe('opensOverSameReadView', () => {
    it('never reuses a read view of another book', () => {
        const t = { slug: 'second', path: 'write-offs/[id]', id: 'w1' }
        expect(opensOverSameReadView(t, '/a/books/main/write-offs/w0')).toBe(false)
        expect(opensOverSameReadView({ ...t, slug: 'main' }, '/a/books/main/write-offs/w0')).toBe(
            true
        )
    })

    it('is false below the read view, on its list, or for a form screen', () => {
        const t = { slug: 'main', path: 'write-offs/[id]', id: 'w1' }
        expect(opensOverSameReadView(t, '/a/books/main/write-offs/w0/x')).toBe(false)
        expect(opensOverSameReadView(t, '/a/books/main/write-offs/')).toBe(false)
        expect(
            opensOverSameReadView({ ...t, path: 'invoices/[id]' }, '/a/books/main/invoices/i0')
        ).toBe(false)
    })
})

describe('shownKeyFor', () => {
    it('opens a hit of another book by its id', () => {
        const t = { slug: 'second', path: 'invoices/[id]', id: 'inv1' }
        expect(shownKeyFor(t, '/a/books/main/invoices/inv1')).toBe('inv1')
        expect(shownKeyFor({ ...t, slug: 'main' }, '/a/books/main/invoices/inv1')).toBe('inv1')
    })
})

describe('crossBookNotice', () => {
    const second = { id: 'b2', slug: 'second', name: 'Second Books' }
    it('names the book a hit opened', () => {
        expect(
            crossBookNotice({ searchTargetSlug: 'second', previousId: 'b1', book: second })
        ).toBe('Opened in Second Books')
    })
    it('says nothing for a book the hit did not name (the hit found no book)', () => {
        expect(
            crossBookNotice({ searchTargetSlug: 'gone', previousId: 'b1', book: second })
        ).toBeNull()
    })
    it('says nothing without a hit, without a previous book, or in the same book', () => {
        expect(
            crossBookNotice({ searchTargetSlug: null, previousId: 'b1', book: second })
        ).toBeNull()
        expect(
            crossBookNotice({ searchTargetSlug: 'second', previousId: null, book: second })
        ).toBeNull()
        expect(
            crossBookNotice({ searchTargetSlug: 'second', previousId: 'b2', book: second })
        ).toBeNull()
    })
})
