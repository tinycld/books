// The actions of the Books New menu. Apart from lib/shell-nav.ts, which holds the sidebar's
// icons, so a module that needs only the actions (lib/sales-lists.ts, read by the e2e
// helpers in Node) does not load the icon library.

export interface NewAction {
    id: string
    label: string
    // The label in the sidebar's New section, when `label` needs its group to be clear
    // there. The customer and vendor pages keep `label`: the page names the group.
    sidebarLabel?: string
    href: string
    column: 'customers' | 'vendors' | 'other'
    available: boolean
    // A transaction for one customer: the customer page's New transaction menu lists it
    // and opens it with `?customerId=<id>`.
    takesCustomer?: true
    // A transaction for one vendor: the vendor page's New transaction menu lists it and
    // opens it with `?vendorId=<id>`.
    takesVendor?: true
}

export const NEW_ACTIONS: NewAction[] = [
    {
        id: 'customer',
        label: 'Customer',
        href: 'customers/new',
        column: 'customers',
        available: true,
    },
    {
        id: 'invoice',
        label: 'Invoice',
        href: 'invoices/new',
        column: 'customers',
        available: true,
        takesCustomer: true,
    },
    {
        id: 'estimate',
        label: 'Estimate',
        href: 'estimates/new',
        column: 'customers',
        available: true,
        takesCustomer: true,
    },
    {
        id: 'sales_receipt',
        label: 'Sales receipt',
        href: 'sales-receipts/new',
        column: 'customers',
        available: true,
        takesCustomer: true,
    },
    {
        id: 'receive_payment',
        label: 'Receive payment',
        href: 'payments/new',
        column: 'customers',
        available: true,
        takesCustomer: true,
    },
    {
        id: 'credit_memo',
        label: 'Credit memo',
        href: 'credit-memos/new',
        column: 'customers',
        available: true,
        takesCustomer: true,
    },
    {
        id: 'refund_receipt',
        label: 'Refund receipt',
        href: 'refund-receipts/new',
        column: 'customers',
        available: true,
        takesCustomer: true,
    },
    {
        id: 'statement',
        label: 'Statement',
        sidebarLabel: 'Customer statement',
        href: 'statements/new',
        column: 'customers',
        available: true,
        takesCustomer: true,
    },
    {
        id: 'vendor',
        label: 'Vendor',
        href: 'vendors/new',
        column: 'vendors',
        available: true,
    },
    {
        id: 'purchase_order',
        label: 'Purchase order',
        href: 'purchase-orders/new',
        column: 'vendors',
        available: true,
        takesVendor: true,
    },
    {
        id: 'bill',
        label: 'Bill',
        href: 'bills/new',
        column: 'vendors',
        available: true,
        takesVendor: true,
    },
    {
        id: 'pay_bills',
        label: 'Pay bills',
        href: 'pay-bills',
        column: 'vendors',
        available: true,
        takesVendor: true,
    },
    {
        id: 'expense',
        label: 'Expense',
        href: 'expenses/new',
        column: 'vendors',
        available: true,
        takesVendor: true,
    },
    {
        id: 'vendor_credit',
        label: 'Vendor credit',
        href: 'vendor-credits/new',
        column: 'vendors',
        available: true,
        takesVendor: true,
    },
    {
        id: 'vendor_refund',
        label: 'Vendor refund',
        href: 'vendor-refunds/new',
        column: 'vendors',
        available: true,
        takesVendor: true,
    },
    {
        id: 'journal-entry',
        label: 'Journal entry',
        href: 'entries/new',
        column: 'other',
        available: true,
    },
    {
        id: 'transfer',
        label: 'Transfer',
        href: 'transfers/new',
        column: 'other',
        available: true,
    },
    {
        id: 'deposit',
        label: 'Bank deposit',
        href: 'deposits/new',
        column: 'other',
        available: true,
    },
    {
        id: 'product',
        label: 'Product or service',
        href: 'products/new',
        column: 'other',
        available: true,
    },
    {
        id: 'inventory_adjustment',
        label: 'Inventory adjustment',
        href: 'inventory-adjustments/new',
        column: 'other',
        available: true,
    },
]

// The label of an action in the sidebar: its New section and its filter results.
export function newActionSidebarLabel(action: NewAction): string {
    return action.sidebarLabel ?? action.label
}
