import type { LucideIcon } from 'lucide-react-native'
import {
    BookOpen,
    FileText,
    Landmark,
    LayoutDashboard,
    List,
    ListChecks,
    Percent,
    Receipt,
    Settings,
    ShoppingCart,
} from 'lucide-react-native'
import type { BooksAccessState } from './access'
import { NEW_ACTIONS, type NewAction } from './new-actions'

export interface SidebarEntry {
    id: string
    label: string
    icon: LucideIcon
    href: string
    // Other paths the entry is active on, as `href` is: the path itself and every path
    // under it.
    activePaths?: readonly string[]
    params?: Record<string, string>
    group?: 'accounting' | 'settings'
    available: boolean
}

export interface ListEntry {
    id: string
    label: string
    description: string
    href: string
    available: boolean
}

export interface NewMenuColumn {
    heading: string
    actions: NewAction[]
}

export const SIDEBAR_ENTRIES: SidebarEntry[] = [
    {
        id: 'dashboard',
        label: 'Dashboard',
        icon: LayoutDashboard,
        href: 'dashboard',
        available: true,
    },
    { id: 'banking', label: 'Banking', icon: Landmark, href: 'banking', available: true },
    // All sales; the six kind tabs and every sales document keep the entry active.
    {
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
    },
    // All purchases; Pay Bills, the five kind tabs and every purchase document (a purchase
    // order too) keep the entry active.
    {
        id: 'expenses',
        label: 'Expenses',
        icon: ShoppingCart,
        href: 'purchases',
        activePaths: [
            'pay-bills',
            'purchase-orders',
            'bills',
            'expenses',
            'bill-payments',
            'vendor-credits',
            'vendor-refunds',
        ],
        available: true,
    },
    // The lists hub; the Inventory adjustments and Bin locations tabs of Products and
    // services have no entry of their own, so their lists and each adjustment keep this
    // entry active.
    {
        id: 'lists',
        label: 'Lists',
        icon: List,
        href: 'lists',
        activePaths: ['inventory-adjustments', 'bins'],
        available: true,
    },
    {
        id: 'accounts',
        label: 'Chart of Accounts',
        icon: BookOpen,
        href: 'accounts',
        group: 'accounting',
        available: true,
    },
    {
        id: 'entries',
        label: 'Journal Entries',
        icon: FileText,
        href: 'entries',
        group: 'accounting',
        available: true,
    },
    {
        id: 'reconcile',
        label: 'Reconcile',
        icon: ListChecks,
        href: 'reconcile',
        group: 'accounting',
        available: true,
    },
    {
        id: 'taxes',
        label: 'Taxes',
        icon: Percent,
        href: 'taxes',
        group: 'settings',
        available: true,
    },
    {
        id: 'settings',
        label: 'Settings',
        icon: Settings,
        href: 'settings',
        group: 'settings',
        available: true,
    },
]

export const LIST_ENTRIES: ListEntry[] = [
    {
        id: 'accounts',
        label: 'Accounts',
        description: 'Chart of accounts',
        href: 'accounts',
        available: true,
    },
    {
        id: 'entries',
        label: 'Journal entries',
        description: 'Manual entries',
        href: 'entries',
        available: true,
    },
    {
        id: 'customers',
        label: 'Customers',
        description: 'People and companies you sell to',
        href: 'customers',
        available: true,
    },
    {
        id: 'vendors',
        label: 'Vendors',
        description: 'People and companies you buy from',
        href: 'vendors',
        available: true,
    },
    {
        id: 'products',
        label: 'Products and services',
        description: 'What you sell and buy, stock and bins',
        href: 'products',
        available: true,
    },
]

const COLUMNS: readonly { column: NewAction['column']; heading: string }[] = [
    { column: 'customers', heading: 'Customers' },
    { column: 'vendors', heading: 'Vendors' },
    { column: 'other', heading: 'Other' },
]

export const isNewActionAvailable = (id: string, actions: readonly NewAction[] = NEW_ACTIONS) =>
    actions.find(action => action.id === id)?.available ?? false

export function availableOnly<T extends { available: boolean }>(entries: readonly T[]): T[] {
    return entries.filter(entry => entry.available)
}

export function newMenuColumns(actions: readonly NewAction[]): NewMenuColumn[] {
    const available = availableOnly(actions)
    return COLUMNS.map(({ column, heading }) => ({
        heading,
        actions: available.filter(action => action.column === column),
    })).filter(column => column.actions.length > 0)
}

export function newMenuForAccess(
    access: BooksAccessState,
    actions: readonly NewAction[] = NEW_ACTIONS
): NewMenuColumn[] {
    if (!access.canWrite) return []
    return newMenuColumns(actions)
}

export function sidebarSections(entries: readonly SidebarEntry[]) {
    return {
        top: entries.filter(entry => entry.group === undefined),
        accounting: entries.filter(entry => entry.group === 'accounting'),
        end: entries.filter(entry => entry.group === 'settings'),
    }
}

function isOnPath(pathname: string, path: string): boolean {
    return pathname.endsWith(`/${path}`) || pathname.includes(`/${path}/`)
}

// The New action whose own route is open (`/invoices/new`, book-relative), or undefined. A New
// action's route is under a navigation entry's path (Sales holds invoices), so while
// one is open the sidebar marks the New action and no navigation entry.
export function activeNewActionId(
    pathname: string,
    actions: readonly NewAction[] = NEW_ACTIONS
): string | undefined {
    const path = pathname.replace(/\/$/, '')
    return actions.find(action => path.endsWith(`/${action.href}`))?.id
}

export function isActivePath(pathname: string, entry: SidebarEntry): boolean {
    const paths = [entry.href, ...(entry.activePaths ?? [])]
    return paths.some(path => isOnPath(pathname, path))
}

// The entry, customer, vendor, product, transfer, invoice, sales receipt, credit memo,
// refund receipt, estimate, purchase order, bill, expense, vendor credit, vendor refund and
// payment forms, Pay Bills, and the entry, transfer, invoice, sales receipt, credit memo,
// refund receipt, estimate, purchase order, bill, expense, vendor credit, vendor refund,
// payment, bill payment, write-off and deposit views (and the deposit form), the inventory
// adjustment screen, and a reconciliation's work screen (its Finish
// bar), own the bottom of the phone screen, so the New button stays off them. The pattern
// needs a child segment, so a bare path keeps the button: the Reconcile accounts screen
// (`/reconcile`), a list (`/entries`, `/customers`, `/vendors`, `/products`,
// `/inventory-adjustments`, the Sales
// lists `/invoices`, `/estimates`, `/sales-receipts`, `/payments`, `/credit-memos`,
// `/refund-receipts`, and the purchase lists `/purchase-orders`, `/bills`, `/expenses`,
// `/bill-payments`, `/vendor-credits`, `/vendor-refunds`), or no screen at all (transfers, write-offs and
// deposits have no list). Pay Bills has no id: `/pay-bills` itself is the form. The
// Reconcile history (`/reconcile/history`) is a list beside the accounts screen, not a
// reconciliation, so it keeps the button too. A report (`/reports/<id>`) is core's report
// view, which leaves no room under its table for the button.
const FAB_FREE_SCREEN =
    /^\/((entries|customers|vendors|products|transfers|invoices|sales-receipts|credit-memos|refund-receipts|estimates|purchase-orders|bills|expenses|vendor-credits|vendor-refunds|payments|bill-payments|write-offs|deposits|inventory-adjustments|reports)\/[^/]+|reconcile\/(?!history\/?$)[^/]+|pay-bills)\/?$/

export function hidesNewFab(pathname: string): boolean {
    return FAB_FREE_SCREEN.test(pathname)
}
