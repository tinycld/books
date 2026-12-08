import { Landmark, LayoutDashboard, List, ListChecks, Percent, Receipt } from 'lucide-react-native'
import { describe, expect, it } from 'vitest'
import { accessFromRow } from '../tinycld/books/lib/access'
import { NEW_ACTIONS, type NewAction } from '../tinycld/books/lib/new-actions'
import {
    activeNewActionId,
    availableOnly,
    hidesNewFab,
    isActivePath,
    isNewActionAvailable,
    LIST_ENTRIES,
    newMenuColumns,
    newMenuForAccess,
    SIDEBAR_ENTRIES,
    type SidebarEntry,
    sidebarSections,
} from '../tinycld/books/lib/shell-nav'

const icon = List

function action(id: string, column: NewAction['column'], available: boolean): NewAction {
    return { id, label: id, href: `${id}`, column, available }
}

function entry(id: string, available: boolean, group?: 'accounting' | 'settings'): SidebarEntry {
    return { id, label: id, icon, href: `${id}`, group, available }
}

describe('registries', () => {
    it('availableOnly drops unavailable entries and keeps order', () => {
        const items = [
            { id: 'a', available: true },
            { id: 'b', available: false },
            { id: 'c', available: true },
            { id: 'd', available: false },
            { id: 'e', available: true },
        ]
        expect(availableOnly(items).map(i => i.id)).toEqual(['a', 'c', 'e'])
    })

    it('SIDEBAR_ENTRIES has Lists and Chart of Accounts and Journal Entries available', () => {
        const byHref = (href: string) => SIDEBAR_ENTRIES.find(e => e.href === href)
        expect(byHref('lists')?.available).toBe(true)
        expect(byHref('accounts')?.available).toBe(true)
        expect(byHref('accounts')?.group).toBe('accounting')
        expect(byHref('entries')?.available).toBe(true)
        expect(byHref('entries')?.group).toBe('accounting')
    })

    it('NEW_ACTIONS has an available Journal entry action in the other column', () => {
        const journal = NEW_ACTIONS.find(a => a.href === 'entries/new')
        expect(journal?.column).toBe('other')
        expect(journal?.available).toBe(true)
    })

    it('NEW_ACTIONS has an available Customer action in the customers column', () => {
        const customer = NEW_ACTIONS.find(a => a.id === 'customer')
        expect(customer).toEqual({
            id: 'customer',
            label: 'Customer',
            href: 'customers/new',
            column: 'customers',
            available: true,
        })
    })

    it('NEW_ACTIONS has an available Vendor action in the vendors column', () => {
        const vendor = NEW_ACTIONS.find(a => a.id === 'vendor')
        expect(vendor).toEqual({
            id: 'vendor',
            label: 'Vendor',
            href: 'vendors/new',
            column: 'vendors',
            available: true,
        })
    })

    it('NEW_ACTIONS has an available Product or service action in the other column, after Bank deposit', () => {
        const product = NEW_ACTIONS.find(a => a.id === 'product')
        expect(product).toEqual({
            id: 'product',
            label: 'Product or service',
            href: 'products/new',
            column: 'other',
            available: true,
        })
        const ids = NEW_ACTIONS.map(a => a.id)
        expect(ids.indexOf('transfer')).toBe(ids.indexOf('journal-entry') + 1)
        expect(ids.indexOf('deposit')).toBe(ids.indexOf('transfer') + 1)
        expect(ids.indexOf('product')).toBe(ids.indexOf('deposit') + 1)
    })

    it('NEW_ACTIONS has an available Transfer action in the other column at transfers/new', () => {
        expect(NEW_ACTIONS.find(a => a.id === 'transfer')).toEqual({
            id: 'transfer',
            label: 'Transfer',
            href: 'transfers/new',
            column: 'other',
            available: true,
        })
    })

    it('NEW_ACTIONS has an available Inventory adjustment action in the other column, after Product or service', () => {
        expect(NEW_ACTIONS.find(a => a.id === 'inventory_adjustment')).toEqual({
            id: 'inventory_adjustment',
            label: 'Inventory adjustment',
            href: 'inventory-adjustments/new',
            column: 'other',
            available: true,
        })
        const ids = NEW_ACTIONS.map(a => a.id)
        expect(ids.indexOf('inventory_adjustment')).toBe(ids.indexOf('product') + 1)
    })

    it('the New menu Other column lists Journal entry, then Transfer, then Bank deposit, then Product or service, then Inventory adjustment', () => {
        const other = newMenuColumns(NEW_ACTIONS).find(c => c.heading === 'Other')
        expect(other?.actions.map(a => a.label)).toEqual([
            'Journal entry',
            'Transfer',
            'Bank deposit',
            'Product or service',
            'Inventory adjustment',
        ])
    })

    it('the New menu starts with the Customers column holding Customer', () => {
        const columns = newMenuColumns(NEW_ACTIONS)
        expect(columns[0]?.heading).toBe('Customers')
        expect(columns[0]?.actions.map(a => a.id)).toEqual([
            'customer',
            'invoice',
            'estimate',
            'sales_receipt',
            'receive_payment',
            'credit_memo',
            'refund_receipt',
            'statement',
        ])
        expect(columns.map(c => c.heading)).toEqual(['Customers', 'Vendors', 'Other'])
        expect(columns[1]?.actions.map(a => a.id)).toEqual([
            'vendor',
            'purchase_order',
            'bill',
            'pay_bills',
            'expense',
            'vendor_credit',
            'vendor_refund',
        ])
    })

    // Pay bills spec §2: + New → Vendors → "Pay bills", after "Bill".
    it('NEW_ACTIONS has an available Pay bills action in the vendors column at pay-bills', () => {
        expect(NEW_ACTIONS.find(a => a.id === 'pay_bills')).toEqual({
            id: 'pay_bills',
            label: 'Pay bills',
            href: 'pay-bills',
            column: 'vendors',
            available: true,
            takesVendor: true,
        })
    })

    it('NEW_ACTIONS has an available Expense action in the vendors column at expenses/new', () => {
        expect(NEW_ACTIONS.find(a => a.id === 'expense')).toEqual({
            id: 'expense',
            label: 'Expense',
            href: 'expenses/new',
            column: 'vendors',
            available: true,
            takesVendor: true,
        })
    })

    it('NEW_ACTIONS has an available Bill action in the vendors column at bills/new', () => {
        expect(NEW_ACTIONS.find(a => a.id === 'bill')).toEqual({
            id: 'bill',
            label: 'Bill',
            href: 'bills/new',
            column: 'vendors',
            available: true,
            takesVendor: true,
        })
    })

    // Vendor credit spec §2: + New → Vendors → "Vendor credit", after "Expense".
    it('NEW_ACTIONS has an available Vendor credit action in the vendors column at vendor-credits/new', () => {
        expect(NEW_ACTIONS.find(a => a.id === 'vendor_credit')).toEqual({
            id: 'vendor_credit',
            label: 'Vendor credit',
            href: 'vendor-credits/new',
            column: 'vendors',
            available: true,
            takesVendor: true,
        })
    })

    // Vendor refund spec §2: + New → Vendors → "Vendor refund", after "Vendor credit".
    it('NEW_ACTIONS has an available Vendor refund action in the vendors column at vendor-refunds/new', () => {
        expect(NEW_ACTIONS.find(a => a.id === 'vendor_refund')).toEqual({
            id: 'vendor_refund',
            label: 'Vendor refund',
            href: 'vendor-refunds/new',
            column: 'vendors',
            available: true,
            takesVendor: true,
        })
    })

    // Purchase order spec §2: "Purchase order" after "Vendor" and before "Bill", taking a
    // vendor so the vendor page's New transaction menu lists it (§3.9).
    it('NEW_ACTIONS has an available Purchase order action in the vendors column at purchase-orders/new', () => {
        expect(NEW_ACTIONS.find(a => a.id === 'purchase_order')).toEqual({
            id: 'purchase_order',
            label: 'Purchase order',
            href: 'purchase-orders/new',
            column: 'vendors',
            available: true,
            takesVendor: true,
        })
    })

    it('the New menu Vendors column lists Vendor, Purchase order, Bill, Pay bills, Expense, Vendor credit, then Vendor refund', () => {
        const vendors = newMenuColumns(NEW_ACTIONS).find(c => c.heading === 'Vendors')
        expect(vendors?.actions.map(a => a.label)).toEqual([
            'Vendor',
            'Purchase order',
            'Bill',
            'Pay bills',
            'Expense',
            'Vendor credit',
            'Vendor refund',
        ])
    })

    it('the New menu puts an available Invoice right after Customer in the Customers column', () => {
        const customers = newMenuColumns(NEW_ACTIONS).find(c => c.heading === 'Customers')
        expect(customers?.actions.map(a => a.label)).toEqual([
            'Customer',
            'Invoice',
            'Estimate',
            'Sales receipt',
            'Receive payment',
            'Credit memo',
            'Refund receipt',
            'Statement',
        ])
        const invoice = NEW_ACTIONS.find(a => a.id === 'invoice')
        expect(invoice).toMatchObject({
            label: 'Invoice',
            href: 'invoices/new',
            column: 'customers',
            available: true,
            takesCustomer: true,
        })
    })

    it('the New menu lists Sales receipt right after Estimate in the Customers column', () => {
        const customers = newMenuColumns(NEW_ACTIONS).find(c => c.heading === 'Customers')
        const labels = customers?.actions.map(a => a.label) ?? []
        expect(labels.indexOf('Sales receipt')).toBe(labels.indexOf('Estimate') + 1)
        expect(NEW_ACTIONS.find(a => a.id === 'sales_receipt')).toMatchObject({
            label: 'Sales receipt',
            href: 'sales-receipts/new',
            column: 'customers',
            available: true,
            takesCustomer: true,
        })
    })

    // Spec §2: + New → Customers → "Estimate", after "Invoice".
    it('the New menu lists an available Estimate right after Invoice, opening a new estimate', () => {
        const customers = newMenuColumns(NEW_ACTIONS).find(c => c.heading === 'Customers')
        const ids = customers?.actions.map(a => a.id) ?? []
        expect(ids.indexOf('estimate')).toBe(ids.indexOf('invoice') + 1)
        expect(NEW_ACTIONS.find(a => a.id === 'estimate')).toEqual({
            id: 'estimate',
            label: 'Estimate',
            href: 'estimates/new',
            column: 'customers',
            available: true,
            takesCustomer: true,
        })
    })

    // Receive payment spec §2: + New → Customers → "Receive payment", after "Sales
    // receipt", taking a customer so the customer page's New transaction menu lists it.
    it('the New menu lists an available Receive payment right after Sales receipt', () => {
        const customers = newMenuColumns(NEW_ACTIONS).find(c => c.heading === 'Customers')
        const ids = customers?.actions.map(a => a.id) ?? []
        expect(ids.indexOf('receive_payment')).toBe(ids.indexOf('sales_receipt') + 1)
        expect(NEW_ACTIONS.find(a => a.id === 'receive_payment')).toEqual({
            id: 'receive_payment',
            label: 'Receive payment',
            href: 'payments/new',
            column: 'customers',
            available: true,
            takesCustomer: true,
        })
    })

    // Customer pages §3.3: the customer page's New transaction menu lists the actions
    // that take a customer.
    // Credit memo spec §2: + New → Customers → "Credit memo", after "Receive payment",
    // taking a customer so the customer page's New transaction menu lists it.
    it('the New menu lists an available Credit memo right after Receive payment', () => {
        const customers = newMenuColumns(NEW_ACTIONS).find(c => c.heading === 'Customers')
        const ids = customers?.actions.map(a => a.id) ?? []
        expect(ids).toContain('credit_memo')
        expect(ids.indexOf('credit_memo')).toBe(ids.indexOf('receive_payment') + 1)
        expect(NEW_ACTIONS.find(a => a.id === 'credit_memo')).toEqual({
            id: 'credit_memo',
            label: 'Credit memo',
            href: 'credit-memos/new',
            column: 'customers',
            available: true,
            takesCustomer: true,
        })
    })

    // Refund receipt spec §2: + New → Customers → "Refund receipt", after "Credit memo".
    // Spec §3.13: the customer page's New transaction menu lists it, so it takes a customer.
    it('the New menu lists an available Refund receipt right after Credit memo', () => {
        const customers = newMenuColumns(NEW_ACTIONS).find(c => c.heading === 'Customers')
        const ids = customers?.actions.map(a => a.id) ?? []
        expect(ids).toContain('refund_receipt')
        expect(ids.indexOf('refund_receipt')).toBe(ids.indexOf('credit_memo') + 1)
        expect(NEW_ACTIONS.find(a => a.id === 'refund_receipt')).toEqual({
            id: 'refund_receipt',
            label: 'Refund receipt',
            href: 'refund-receipts/new',
            column: 'customers',
            available: true,
            takesCustomer: true,
        })
    })

    it('flags exactly Invoice, Estimate, Sales receipt, Receive payment, Credit memo and Refund receipt as taking a customer', () => {
        expect(NEW_ACTIONS.filter(a => a.takesCustomer).map(a => a.id)).toEqual([
            'invoice',
            'estimate',
            'sales_receipt',
            'receive_payment',
            'credit_memo',
            'refund_receipt',
            'statement',
        ])
        for (const other of NEW_ACTIONS.filter(a => !a.takesCustomer)) {
            expect(other).not.toHaveProperty('takesCustomer')
        }
    })

    // Vendor pages §3.3: the vendor page's New transaction menu lists the actions that
    // take a vendor.
    it('flags exactly purchase_order, bill, pay_bills, expense, vendor_credit and vendor_refund as taking a vendor', () => {
        expect(NEW_ACTIONS.filter(a => a.takesVendor).map(a => a.id)).toEqual([
            'purchase_order',
            'bill',
            'pay_bills',
            'expense',
            'vendor_credit',
            'vendor_refund',
        ])
        for (const other of NEW_ACTIONS.filter(a => !a.takesVendor)) {
            expect(other).not.toHaveProperty('takesVendor')
        }
    })

    it('no action takes both a customer and a vendor', () => {
        expect(NEW_ACTIONS.filter(a => a.takesCustomer && a.takesVendor)).toEqual([])
        expect(NEW_ACTIONS.some(a => a.takesVendor)).toBe(true)
    })

    it('LIST_ENTRIES has an available Accounts entry', () => {
        const accounts = LIST_ENTRIES.find(e => e.href === 'accounts')
        expect(accounts?.available).toBe(true)
    })

    it('LIST_ENTRIES has an available Journal entries card', () => {
        const entries = LIST_ENTRIES.find(e => e.href === 'entries')
        expect(entries?.id).toBe('entries')
        expect(entries?.available).toBe(true)
    })

    it('LIST_ENTRIES has an available Customers card', () => {
        const customers = LIST_ENTRIES.find(e => e.id === 'customers')
        expect(customers).toEqual({
            id: 'customers',
            label: 'Customers',
            description: 'People and companies you sell to',
            href: 'customers',
            available: true,
        })
    })

    it('LIST_ENTRIES has an available Vendors card', () => {
        const vendors = LIST_ENTRIES.find(e => e.id === 'vendors')
        expect(vendors).toEqual({
            id: 'vendors',
            label: 'Vendors',
            description: 'People and companies you buy from',
            href: 'vendors',
            available: true,
        })
    })

    // Inventory-adjust spec §2 (Q2): the card stays the way in to the tab strip of
    // Products and services, Inventory adjustments and Bin locations.
    it('LIST_ENTRIES has an available Products and services card after Vendors', () => {
        const products = LIST_ENTRIES.find(e => e.id === 'products')
        expect(products).toEqual({
            id: 'products',
            label: 'Products and services',
            description: 'What you sell and buy, stock and bins',
            href: 'products',
            available: true,
        })
        const ids = LIST_ENTRIES.map(e => e.id)
        expect(ids.indexOf('products')).toBe(ids.indexOf('vendors') + 1)
    })
})

describe('settings sidebar entry', () => {
    const settings = SIDEBAR_ENTRIES.find(e => e.id === 'settings')

    it('is available with href settings in the settings group', () => {
        expect(settings?.available).toBe(true)
        expect(settings?.href).toBe('settings')
        expect(settings?.group).toBe('settings')
    })

    it('sidebarSections puts it in end, after Taxes, and not in top or accounting', () => {
        const sections = sidebarSections(availableOnly(SIDEBAR_ENTRIES))
        expect(sections.end.map(e => e.id)).toEqual(['taxes', 'settings'])
        expect(sections.top.map(e => e.id)).not.toContain('settings')
        expect(sections.accounting.map(e => e.id)).not.toContain('settings')
    })

    it('stays last in the rendered order', () => {
        const { top, accounting, end } = sidebarSections(availableOnly(SIDEBAR_ENTRIES))
        const rendered = [...top, ...accounting, ...end]
        expect(rendered[rendered.length - 1]?.id).toBe('settings')
    })
})

// Dashboard spec §2: a new first entry in the top group, above Banking, shown to every
// Books reader; no + New item, no Lists hub card, and the phone New button shows.
describe('dashboard sidebar entry', () => {
    function dashboardEntry(): SidebarEntry {
        const dashboard = SIDEBAR_ENTRIES.find(e => e.id === 'dashboard')
        if (!dashboard) throw new Error('SIDEBAR_ENTRIES has no dashboard entry')
        return dashboard
    }

    it('is the first entry, in the top group above Banking', () => {
        expect(SIDEBAR_ENTRIES[0]).toEqual({
            id: 'dashboard',
            label: 'Dashboard',
            icon: LayoutDashboard,
            href: 'dashboard',
            available: true,
        })
        expect(SIDEBAR_ENTRIES[0]?.group).toBeUndefined()
        expect(sidebarSections(availableOnly(SIDEBAR_ENTRIES)).top.map(e => e.id)).toEqual([
            'dashboard',
            'banking',
            'sales',
            'expenses',
            'lists',
        ])
    })

    it('has no New action and no Lists card, and keeps the New button', () => {
        for (const item of [...NEW_ACTIONS, ...LIST_ENTRIES]) {
            expect(item.id).not.toBe('dashboard')
            expect(item.href).not.toBe('dashboard')
        }
        expect(hidesNewFab('/dashboard')).toBe(false)
    })

    it('is active on the dashboard and not on the Lists hub', () => {
        expect(isActivePath('/dashboard', dashboardEntry())).toBe(true)
        expect(isActivePath('/lists', dashboardEntry())).toBe(false)
    })
})

describe('banking sidebar entry', () => {
    it('is the second entry, in the top group above Lists, with no New action, Lists card or hidden FAB', () => {
        expect(SIDEBAR_ENTRIES[1]).toEqual({
            id: 'banking',
            label: 'Banking',
            icon: Landmark,
            href: 'banking',
            available: true,
        })
        expect(SIDEBAR_ENTRIES[1]?.group).toBeUndefined()
        expect(sidebarSections(availableOnly(SIDEBAR_ENTRIES)).top.map(e => e.id)).toEqual([
            'dashboard',
            'banking',
            'sales',
            'expenses',
            'lists',
        ])
        for (const item of [...NEW_ACTIONS, ...LIST_ENTRIES]) {
            expect(item.id).not.toBe('banking')
            expect(item.href).not.toBe('banking')
        }
        expect(hidesNewFab('/banking')).toBe(false)
    })
})

// Sales lists spec §2: the Sales entry sits between Banking and Lists, opens All sales,
// and is active on the six list routes and on every sales document.
describe('sales sidebar entry', () => {
    function salesEntry(): SidebarEntry {
        const sales = SIDEBAR_ENTRIES.find(e => e.id === 'sales')
        if (!sales) throw new Error('SIDEBAR_ENTRIES has no sales entry')
        return sales
    }

    it('is the third top entry, between Banking and Expenses, at sales', () => {
        expect(SIDEBAR_ENTRIES[2]).toEqual({
            id: 'sales',
            label: 'Sales',
            icon: Receipt,
            href: 'sales',
            activePaths: [
                'invoices',
                'estimates',
                'sales-receipts',
                'payments',
                'credit-memos',
                'refund-receipts',
            ],
            available: true,
        })
        const top = sidebarSections(availableOnly(SIDEBAR_ENTRIES)).top.map(e => e.id)
        expect(top.slice(1, 4)).toEqual(['banking', 'sales', 'expenses'])
    })

    it.each([
        '/sales',
        '/invoices',
        '/invoices/abc',
        '/payments/new',
        '/credit-memos/abc',
        '/refund-receipts',
        '/refund-receipts/abc',
    ])('is active on %s', pathname => {
        expect(isActivePath(pathname, salesEntry())).toBe(true)
    })

    it.each(['/bill-payments/abc', '/bills'])('is not active on %s', pathname => {
        expect(isActivePath(pathname, salesEntry())).toBe(false)
    })

    it.each([
        '/sales',
        '/invoices',
        '/payments',
    ])('keeps the New button on the list route %s', pathname => {
        expect(hidesNewFab(pathname)).toBe(false)
    })
})

// Purchase lists spec §2: the Expenses entry sits between Sales and Lists, opens All
// purchases, and is active on Pay Bills, the six list routes and every purchase document.
describe('expenses sidebar entry', () => {
    const PURCHASE_PATHS = [
        '/purchases',
        '/pay-bills',
        '/bills',
        '/bills/x',
        '/expenses/new',
        '/bill-payments/x',
        '/vendor-credits/new',
        '/vendor-refunds/x',
        // Purchase order spec §2: the Expenses entry stays active on the order's routes.
        '/purchase-orders',
        '/purchase-orders/new',
        '/purchase-orders/x',
    ]

    function entryOf(id: string): SidebarEntry {
        const found = SIDEBAR_ENTRIES.find(e => e.id === id)
        if (!found) throw new Error(`SIDEBAR_ENTRIES has no ${id} entry`)
        return found
    }

    it('is an available top entry between Sales and Lists, at purchases', () => {
        expect(entryOf('expenses')).toMatchObject({
            id: 'expenses',
            label: 'Expenses',
            href: 'purchases',
            available: true,
        })
        expect(entryOf('expenses').group).toBeUndefined()
        const ids = SIDEBAR_ENTRIES.map(e => e.id)
        expect(ids.indexOf('expenses')).toBe(ids.indexOf('sales') + 1)
        expect(ids.indexOf('lists')).toBe(ids.indexOf('expenses') + 1)
    })

    it.each(PURCHASE_PATHS)('is active on %s, and Sales is not', pathname => {
        expect(isActivePath(pathname, entryOf('expenses'))).toBe(true)
        expect(isActivePath(pathname, entryOf('sales'))).toBe(false)
    })

    it.each(['/sales', '/vendors/x'])('is not active on %s', pathname => {
        expect(isActivePath(pathname, entryOf('expenses'))).toBe(false)
    })

    it.each([
        '/purchases',
        '/bills',
        '/expenses',
        '/bill-payments',
        '/vendor-credits',
        '/vendor-refunds',
    ])('keeps the New button on the list route %s', pathname => {
        expect(hidesNewFab(pathname)).toBe(false)
    })

    it.each(['/pay-bills', '/bills/x'])('hides the New button on %s', pathname => {
        expect(hidesNewFab(pathname)).toBe(true)
    })

    // Purchase order spec §2: `hidesNewFab` gains `purchase-orders` (the form and the read
    // view draw their own bars).
    it.each([
        '/purchase-orders/new',
        '/purchase-orders/new',
        '/purchase-orders/x',
    ])('hides the New button on the purchase order screen %s', pathname => {
        expect(hidesNewFab(pathname)).toBe(true)
    })
})

describe('taxes sidebar entry', () => {
    const taxes = SIDEBAR_ENTRIES.find(e => e.id === 'taxes')

    it('is an available Taxes entry at taxes in the settings group', () => {
        expect(taxes).toEqual({
            id: 'taxes',
            label: 'Taxes',
            icon: Percent,
            href: 'taxes',
            group: 'settings',
            available: true,
        })
    })

    it('is active on the Taxes page', () => {
        if (!taxes) throw new Error('SIDEBAR_ENTRIES has no taxes entry')
        expect(isActivePath('/taxes', taxes)).toBe(true)
    })

    it('keeps the New button on the Taxes page', () => {
        expect(hidesNewFab('/taxes')).toBe(false)
    })
})

// Reconcile spec §2: Reconcile is in the Accounting group, right after Journal Entries; the
// work screen's phone Finish bar owns the bottom, so the New button stays off it (plan
// settled difference 6).
describe('reconcile sidebar entry', () => {
    it('is an available Accounting entry at reconcile, directly after entries', () => {
        expect(SIDEBAR_ENTRIES.find(e => e.id === 'reconcile')).toEqual({
            id: 'reconcile',
            label: 'Reconcile',
            icon: ListChecks,
            href: 'reconcile',
            group: 'accounting',
            available: true,
        })
        const ids = SIDEBAR_ENTRIES.map(e => e.id)
        expect(ids.indexOf('reconcile')).toBe(ids.indexOf('entries') + 1)
        const accounting = sidebarSections(availableOnly(SIDEBAR_ENTRIES)).accounting.map(e => e.id)
        expect(accounting.indexOf('reconcile')).toBe(accounting.indexOf('entries') + 1)
    })

    it('hides the New button on a reconciliation and keeps it on the accounts screen', () => {
        expect(hidesNewFab('/reconcile/abc123def456ghi')).toBe(true)
        expect(hidesNewFab('/reconcile/abc123def456ghi/')).toBe(true)
        expect(hidesNewFab('/reconcile')).toBe(false)
        expect(hidesNewFab('/reconcile/')).toBe(false)
    })

    // Reconciliation report spec §2: books/reconcile/history is a list path, not a record.
    it('keeps the New button on the history and hides it on a reconciliation', () => {
        expect(hidesNewFab('/reconcile/history')).toBe(false)
        expect(hidesNewFab('/reconcile/history/')).toBe(false)
        expect(hidesNewFab('/reconcile/history')).toBe(false)
        expect(hidesNewFab('/reconcile/historyabcdefgh')).toBe(true)
        expect(hidesNewFab('/reconcile/rrptseedcrd0831')).toBe(true)
    })
})

// Inventory-adjust spec §2 (Q2): the Inventory adjustments tab of Products and services has
// no sidebar entry of its own, so the Lists entry stays active on its list and on each
// adjustment; the form and the read view draw their own bars, so the New button hides.
describe('inventory adjustments', () => {
    function listsEntry(): SidebarEntry {
        const lists = SIDEBAR_ENTRIES.find(e => e.id === 'lists')
        if (!lists) throw new Error('SIDEBAR_ENTRIES has no lists entry')
        return lists
    }

    it('the Lists entry names books/inventory-adjustments in its activePaths', () => {
        expect(listsEntry().activePaths).toContain('inventory-adjustments')
    })

    it.each([
        '/inventory-adjustments',
        '/inventory-adjustments/',
        '/inventory-adjustments/iadjposted00012',
        '/inventory-adjustments/new',
    ])('the Lists entry is active on %s, and no other entry is', pathname => {
        expect(isActivePath(pathname, listsEntry())).toBe(true)
        const others = SIDEBAR_ENTRIES.filter(e => e.id !== 'lists')
        expect(others.filter(e => isActivePath(pathname, e)).map(e => e.id)).toEqual([])
    })

    it('the Lists entry is not active on a near-miss segment', () => {
        expect(isActivePath('/inventory-adjustments-old', listsEntry())).toBe(false)
    })

    it('keeps the New button on the list', () => {
        expect(hidesNewFab('/inventory-adjustments')).toBe(false)
        expect(hidesNewFab('/inventory-adjustments/')).toBe(false)
    })

    it.each([
        '/inventory-adjustments/new',
        '/inventory-adjustments/new/',
        '/inventory-adjustments/iadjposted00012',
        '/inventory-adjustments/5/',
    ])('hides the New button on the adjustment screen %s', pathname => {
        expect(hidesNewFab(pathname)).toBe(true)
    })
})

// Inventory-adjust spec §2 (Q2): the Bin locations tab (`bins`) has no sidebar entry
// of its own either, so the Lists entry stays active on it.
describe('bin locations', () => {
    function listsEntry(): SidebarEntry {
        const lists = SIDEBAR_ENTRIES.find(e => e.id === 'lists')
        if (!lists) throw new Error('SIDEBAR_ENTRIES has no lists entry')
        return lists
    }

    it('the Lists entry names books/bins in its activePaths', () => {
        expect(listsEntry().activePaths).toContain('bins')
    })

    it.each([
        '/bins',
        '/bins/',
    ])('the Lists entry is active on %s, and no other entry is', pathname => {
        expect(isActivePath(pathname, listsEntry())).toBe(true)
        const others = SIDEBAR_ENTRIES.filter(e => e.id !== 'lists')
        expect(others.filter(e => isActivePath(pathname, e)).map(e => e.id)).toEqual([])
    })

    it('the Lists entry is not active on a near-miss segment', () => {
        expect(isActivePath('/bins-old', listsEntry())).toBe(false)
    })
})

// The Books reports are a section of the sidebar (components/sidebar/ReportsSection.tsx);
// the fixed navigation has no Reports entry, so a screen shortcut cannot name it.
describe('no reports sidebar entry', () => {
    it('is not in the fixed navigation', () => {
        expect(SIDEBAR_ENTRIES.some(e => e.id === 'reports')).toBe(false)
        expect(SIDEBAR_ENTRIES.some(e => e.href === 'reports')).toBe(false)
    })
})

describe('registry integrity', () => {
    it.each([
        ['SIDEBAR_ENTRIES', SIDEBAR_ENTRIES],
        ['NEW_ACTIONS', NEW_ACTIONS],
        ['LIST_ENTRIES', LIST_ENTRIES],
    ])('%s has unique ids and hrefs', (_name, items) => {
        const ids = items.map(i => i.id)
        const hrefs = items.map(i => i.href)
        expect(new Set(ids).size).toBe(ids.length)
        expect(new Set(hrefs).size).toBe(hrefs.length)
    })
})

describe('newMenuColumns', () => {
    it('keeps only the available action within a mixed column', () => {
        const columns = newMenuColumns([
            action('c1', 'customers', true),
            action('c2', 'customers', false),
        ])
        expect(columns).toHaveLength(1)
        expect(columns[0]?.actions.map(a => a.id)).toEqual(['c1'])
    })

    it('orders columns Customers, Vendors, Other and drops all-unavailable columns', () => {
        const actions = [
            action('j', 'other', true),
            action('v', 'vendors', true),
            action('c1', 'customers', false),
            action('c2', 'customers', false),
        ]
        const columns = newMenuColumns(actions)
        expect(columns.map(c => c.heading)).toEqual(['Vendors', 'Other'])

        const all = newMenuColumns([
            action('j', 'other', true),
            action('v', 'vendors', true),
            action('c', 'customers', true),
        ])
        expect(all.map(c => c.heading)).toEqual(['Customers', 'Vendors', 'Other'])
        expect(all[0]?.actions.map(a => a.id)).toEqual(['c'])
    })

    it('returns [] when no action is available', () => {
        expect(newMenuColumns([action('c', 'customers', false)])).toEqual([])
        expect(newMenuColumns([])).toEqual([])
    })
})

describe('newMenuForAccess', () => {
    const actions = [action('c', 'customers', true), action('j', 'other', true)]

    it.each(['none', 'read_only'])('returns [] for %s even with available actions', level => {
        expect(newMenuForAccess(accessFromRow({ level }, true), actions)).toEqual([])
    })

    it.each(['bookkeeper', 'admin'])('returns the columns for %s', level => {
        const columns = newMenuForAccess(accessFromRow({ level }, true), actions)
        expect(columns.map(c => c.heading)).toEqual(['Customers', 'Other'])
    })
})

describe('sidebarSections', () => {
    it('splits accounting entries from the rest', () => {
        const sections = sidebarSections([
            entry('lists', true),
            entry('accounts', true, 'accounting'),
            entry('entries', true, 'accounting'),
        ])
        expect(sections.top.map(e => e.id)).toEqual(['lists'])
        expect(sections.accounting.map(e => e.id)).toEqual(['accounts', 'entries'])
    })

    it('returns an empty accounting list when none is available', () => {
        const sections = sidebarSections(
            availableOnly([entry('lists', true), entry('accounts', false, 'accounting')])
        )
        expect(sections.accounting).toEqual([])
        expect(sections.top.map(e => e.id)).toEqual(['lists'])
    })
})

describe('isActivePath', () => {
    const lists = entry('lists', true)
    const accounts = entry('accounts', true, 'accounting')

    it('matches the exact path and sub-paths only', () => {
        expect(isActivePath('/lists', lists)).toBe(true)
        expect(isActivePath('/accounts', lists)).toBe(false)
        expect(isActivePath('/accounts/42', accounts)).toBe(true)
    })

    it('does not match a near-miss segment', () => {
        expect(isActivePath('/accounts-foo', accounts)).toBe(false)
    })

    it('matches a trailing slash', () => {
        expect(isActivePath('/lists/', lists)).toBe(true)
    })

    it('does not match a path with a query string (pathname only is expected)', () => {
        expect(isActivePath('/lists?x=1', lists)).toBe(false)
    })
})

describe('isNewActionAvailable', () => {
    it('is true for journal-entry with the real NEW_ACTIONS', () => {
        expect(isNewActionAvailable('journal-entry')).toBe(true)
    })

    it('is true for a passed list where the action is available', () => {
        expect(
            isNewActionAvailable('journal-entry', [action('journal-entry', 'other', true)])
        ).toBe(true)
    })

    it('is false for an unknown id', () => {
        expect(isNewActionAvailable('nope', [action('journal-entry', 'other', true)])).toBe(false)
        expect(isNewActionAvailable('nope')).toBe(false)
    })
})

describe('hidesNewFab', () => {
    it.each([
        '/entries',
        '/entries/',
        '/a/entries/books',
        '/accounts',
        '/customers',
        '/customers/',
        '/vendors',
        '/vendors/',
        '/products',
        '/products/',
        '/bills',
        '/bills/',
    ])('keeps the New button on %s', path => {
        expect(hidesNewFab(path)).toBe(false)
    })

    it.each([
        '/entries/new',
        '/entries/new/',
        '/entries/abc123',
        '/entries/abc123/',
        '/customers/abc',
        '/customers/new',
        '/vendors/abc',
        '/vendors/new',
        '/products/abc',
        '/products/new',
        '/transfers/new',
        '/transfers/abc123',
        '/transfers/abc123/',
        '/invoices/new',
        '/invoices/abc',
        '/invoices/abc123/',
        '/sales-receipts/new',
        '/sales-receipts/abc',
        '/credit-memos/new',
        '/credit-memos/abc',
        '/refund-receipts/new',
        '/refund-receipts/abc',
        '/estimates/new',
        '/estimates/abc',
        '/bills/new',
        '/bills/abc',
        '/bills/abc123/',
        '/expenses/new',
        '/expenses/abc',
        '/expenses/abc123/',
        '/vendor-credits/new',
        '/vendor-credits/abc',
        '/vendor-credits/abc123/',
        '/vendor-refunds/new',
        '/vendor-refunds/abc',
        '/vendor-refunds/abc123/',
        '/payments/new',
        '/payments/x',
        '/payments/abc123/',
        '/pay-bills',
        '/pay-bills/',
        '/pay-bills',
        '/bill-payments/x',
        '/bill-payments/abc123/',
        '/write-offs/abc',
        '/write-offs/abc123/',
        // Bank deposit spec §2: both deposit routes are pushed pages.
        '/deposits/new',
        '/deposits/new/',
        '/deposits/seeddeposit0001',
        '/deposits/abc123/',
    ])('hides the New button on %s', path => {
        expect(hidesNewFab(path)).toBe(true)
    })
})

describe('activeNewActionId', () => {
    it('names the New action whose own route is open', () => {
        expect(activeNewActionId('/invoices/new')).toBe('invoice')
        expect(activeNewActionId('/invoices/new/')).toBe('invoice')
        expect(activeNewActionId('/pay-bills')).toBe('pay_bills')
        expect(activeNewActionId('/customers/new')).toBe('customer')
    })

    it('names none on a list or a record', () => {
        expect(activeNewActionId('/invoices')).toBeUndefined()
        expect(activeNewActionId('/invoices/abc')).toBeUndefined()
        expect(activeNewActionId('/dashboard')).toBeUndefined()
    })
})
