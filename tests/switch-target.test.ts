import { describe, expect, it } from 'vitest'
import { shownBookRoute } from '../tinycld/books/lib/stack-screens'
import {
    type BookGates,
    bookScreensOf,
    isRecordIdName,
    type SwitchScreen,
    switchTarget,
} from '../tinycld/books/lib/switch-target'

// The book-relative route patterns of a small Books route tree (the router's own tree in the
// app). `deposits` has no list route, as in the app.
const ROUTES = new Set([
    '',
    'dashboard',
    'setup',
    'customers',
    'customers/new',
    'customers/[id]',
    'deposits/new',
    'deposits/[id]',
    'entries',
    'entries/[id]',
    'accounts',
    'accounts/import',
    'accounts/[id]',
    'invoices',
    'invoices/new',
    'invoices/[id]',
    'products',
    'reports',
    'reports/new',
    'reports/[report]',
    'settings',
    'settings/[section]',
    'history/[collection]/[id]',
])

function screen(pattern: string, params: Record<string, unknown> = {}): SwitchScreen {
    return { pattern, params }
}

// A bookkeeper (writes, no admin flag); `canWrite` false is a reader.
function gatesOf(canWrite: boolean, admin: Partial<BookGates> = {}): BookGates {
    return { canWrite, isAdmin: false, isBooksAdmin: false, isBookAdmin: false, ...admin }
}

function target(screens: SwitchScreen[], canWrite = true) {
    return switchTarget({ screens, routes: ROUTES, gates: gatesOf(canWrite) })
}

describe('isRecordIdName', () => {
    it('is true for `id` and a name that ends in `Id`', () => {
        expect(isRecordIdName('id')).toBe(true)
        expect(isRecordIdName('customerId')).toBe(true)
        expect(isRecordIdName('replacesId')).toBe(true)
    })

    it('is false for other names', () => {
        expect(isRecordIdName('tab')).toBe(false)
        expect(isRecordIdName('section')).toBe(false)
        expect(isRecordIdName('report')).toBe(false)
        expect(isRecordIdName('valid')).toBe(false)
        expect(isRecordIdName('Id')).toBe(false)
    })
})

describe('switchTarget: the stack', () => {
    it('opens the top screen when it names no record', () => {
        expect(target([screen('dashboard'), screen('customers/new')])).toBe('customers/new')
        expect(target([screen('customers')])).toBe('customers')
    })

    it('opens the list below a record that the list opened', () => {
        const stack = [screen('customers'), screen('customers/[id]', { id: 'QCBL' })]
        expect(target(stack)).toBe('customers')
    })

    it('opens the screen below a record with no list route', () => {
        const stack = [screen('entries'), screen('deposits/[id]', { id: 'dep1' })]
        expect(target(stack)).toBe('entries')
    })

    it('passes over every record on the stack', () => {
        const stack = [
            screen('dashboard'),
            screen('customers/[id]', { id: 'c1' }),
            screen('invoices/[id]', { id: 'i1' }),
        ]
        expect(target(stack)).toBe('dashboard')
    })
})

describe('switchTarget: no usable screen on the stack', () => {
    it('trims a record route to its list', () => {
        expect(target([screen('customers/[id]', { id: 'QCBL' })])).toBe('customers')
    })

    it('trims a nested record route to the list', () => {
        const routes = new Set([...ROUTES, 'bills', 'bills/[id]/edit'])
        const screens = [screen('bills/[id]/edit', { id: 'b1' })]
        expect(switchTarget({ screens, routes, gates: gatesOf(true) })).toBe('bills')
    })

    it('opens the dashboard when no part of the route is a route', () => {
        expect(target([screen('deposits/[id]', { id: 'd1' })])).toBe('dashboard')
        const history = screen('history/[collection]/[id]', { collection: 'x', id: 'r1' })
        expect(target([history])).toBe('dashboard')
    })

    it('opens the dashboard for an empty stack', () => {
        expect(target([])).toBe('dashboard')
    })
})

describe('switchTarget: the dashboard aliases', () => {
    it('opens the dashboard for the book root and for setup', () => {
        expect(target([screen('')])).toBe('dashboard')
        expect(target([screen('setup')])).toBe('dashboard')
    })
})

describe('switchTarget: write pages', () => {
    it('keeps a write page when the user can write in the target book', () => {
        expect(target([screen('customers/new')], true)).toBe('customers/new')
        expect(target([screen('accounts/import')], true)).toBe('accounts/import')
    })

    it('opens the list of a write page when the user cannot write', () => {
        expect(target([screen('customers/new')], false)).toBe('customers')
        expect(target([screen('accounts/import')], false)).toBe('accounts')
    })

    it('goes on down the stack when a write page has no list route', () => {
        const stack = [screen('entries'), screen('deposits/new')]
        expect(target(stack, false)).toBe('entries')
        expect(target([screen('deposits/new')], false)).toBe('dashboard')
    })

    it('opens the list of a trimmed record edit page when the user cannot write', () => {
        const routes = new Set([...ROUTES, 'bills', 'bills/[id]/edit'])
        const screens = [screen('bills/[id]/edit', { id: 'b1' })]
        expect(switchTarget({ screens, routes, gates: gatesOf(false) })).toBe('bills')
    })
})

describe('switchTarget: Settings sections', () => {
    const access = screen('settings/[section]', { section: 'access' })
    const books = screen('settings/[section]', { section: 'books' })

    function settingsTarget(screens: SwitchScreen[], gates: BookGates) {
        return switchTarget({ screens, routes: ROUTES, gates })
    }

    it('keeps a section that the gate of the Settings screen opens', () => {
        expect(settingsTarget([access], gatesOf(true, { isBookAdmin: true }))).toBe(
            'settings/access'
        )
        expect(settingsTarget([books], gatesOf(true, { isBooksAdmin: true }))).toBe(
            'settings/books'
        )
        expect(settingsTarget([access], gatesOf(true, { isAdmin: true }))).toBe('settings/access')
        expect(target([screen('settings/[section]', { section: 'company' })], false)).toBe(
            'settings/company'
        )
    })

    it('opens Settings for a section that the user cannot open in the target book', () => {
        expect(settingsTarget([access], gatesOf(true))).toBe('settings')
        expect(settingsTarget([books], gatesOf(true, { isBookAdmin: true }))).toBe('settings')
    })

    it('opens Settings, not a screen below it, for a refused section', () => {
        expect(settingsTarget([screen('customers'), access], gatesOf(true))).toBe('settings')
    })

    it('opens the dashboard when Settings is not a route either', () => {
        const routes = new Set(['dashboard', 'settings/[section]'])
        const gates = gatesOf(true)
        expect(switchTarget({ screens: [access], routes, gates })).toBe('dashboard')
    })
})

describe('switchTarget: params', () => {
    it('keeps the params that name no record', () => {
        const params = { tab: 'pdf', fresh: 'n1' }
        expect(target([screen('invoices/new', params)])).toBe('invoices/new?tab=pdf&fresh=n1')
        expect(target([screen('products', { low: '1' })])).toBe('products?low=1')
    })

    it('drops the params that name a record of the old book', () => {
        const params = { customerId: 'c1', replacesId: 'i9', tab: 'pdf' }
        expect(target([screen('invoices/new', params)])).toBe('invoices/new?tab=pdf')
    })

    it('drops the params of a record screen that it passes over', () => {
        const stack = [screen('customers'), screen('customers/[id]', { id: 'c1', tab: 'notes' })]
        expect(target(stack)).toBe('customers')
    })

    it("drops the query of a page that it trims or strips: the params are that page's", () => {
        const screens = [screen('customers/[id]', { id: 'c1', tab: 'notes' })]
        expect(target(screens)).toBe('customers')
        expect(target([screen('invoices/new', { tab: 'pdf' })], false)).toBe('invoices')
    })

    it('keeps a dynamic segment above the trimmed part of a route', () => {
        const routes = new Set([...ROUTES, 'settings/[section]/rows/[id]'])
        const screens = [screen('settings/[section]/rows/[id]', { section: 'tax', id: 'r1' })]
        expect(switchTarget({ screens, routes, gates: gatesOf(true) })).toBe('settings/tax')
    })

    it('fills a dynamic segment that names no record', () => {
        const screens = [screen('settings/[section]', { section: 'company' })]
        expect(target(screens)).toBe('settings/company')
    })

    it('drops the navigation keys and the book slug', () => {
        const params = { bookSlug: 'main', screen: 'x', params: { a: 1 }, tab: 't' }
        expect(target([screen('invoices', params)])).toBe('invoices?tab=t')
    })

    it('encodes a value and keeps each value of a list', () => {
        const params = { note: 'a b&c', tab: ['x', 'y'] }
        expect(target([screen('invoices', params)])).toBe('invoices?note=a%20b%26c&tab=x&tab=y')
    })

    it('keeps the report and drops all of its params', () => {
        const params = { report: 'rpt1', dr: 'books/customers/c1', 'p-period': 'ytd', d: 'r2' }
        expect(target([screen('reports/[report]', params)])).toBe('reports/rpt1')
    })
})

describe('bookScreensOf', () => {
    it('gives each screen of the book stack, a kind route as its child screens', () => {
        const book = {
            name: '[bookSlug]',
            params: { bookSlug: 'main' },
            state: {
                routes: [
                    { name: 'dashboard', params: { bookSlug: 'main' } },
                    {
                        name: 'customers',
                        state: {
                            routes: [
                                { name: 'index', params: {} },
                                { name: '[id]', params: { id: 'c1', tab: 'notes' } },
                            ],
                        },
                    },
                    { name: 'accounts/index', params: {} },
                ],
            },
        }
        expect(bookScreensOf(book)).toEqual([
            { pattern: 'dashboard', params: { bookSlug: 'main' } },
            { pattern: 'customers', params: {} },
            { pattern: 'customers/[id]', params: { id: 'c1', tab: 'notes' } },
            { pattern: 'accounts', params: {} },
        ])
    })

    it('reads a kind route whose own state is not built from its pushed child', () => {
        const book = {
            name: '[bookSlug]',
            state: {
                routes: [
                    {
                        name: 'invoices',
                        params: { screen: 'new', params: { tab: 'pdf' } },
                    },
                ],
            },
        }
        expect(bookScreensOf(book)).toEqual([{ pattern: 'invoices/new', params: { tab: 'pdf' } }])
    })

    it('gives the book root as an empty pattern, and nothing for a book with no stack', () => {
        const book = { name: '[bookSlug]', state: { routes: [{ name: 'index' }] } }
        expect(bookScreensOf(book)).toEqual([{ pattern: '', params: {} }])
        expect(bookScreensOf({ name: '[bookSlug]' })).toEqual([])
        expect(bookScreensOf(null)).toEqual([])
    })
})

describe('shownBookRoute', () => {
    it('finds the book route on the focused path', () => {
        const book = { key: 'b2', name: '[bookSlug]', params: { bookSlug: 'second' } }
        const root = {
            routes: [
                {
                    key: 'app',
                    name: 'a',
                    state: {
                        index: 1,
                        routes: [
                            { key: 'b1', name: '[bookSlug]', params: { bookSlug: 'main' } },
                            book,
                        ],
                    },
                },
            ],
        }
        expect(shownBookRoute(root)).toBe(book)
    })

    it('is null when no book route is on the focused path', () => {
        expect(shownBookRoute({ routes: [{ key: 's', name: 'settings' }] })).toBeNull()
        expect(shownBookRoute(undefined)).toBeNull()
    })
})
