import { describe, expect, it } from 'vitest'
import { DEFAULT_DASHBOARD_PREFS, drawnWidgets } from '../tinycld/books/lib/dashboard-prefs'

// Inventory-reports spec §3.5: while the book has no active Inventory item (the Low stock
// read's state is `hidden`), the grid does not draw the widget and it takes no cell.
describe('drawnWidgets', () => {
    it('leaves Low stock out while its state is hidden', () => {
        expect(drawnWidgets(DEFAULT_DASHBOARD_PREFS, true)).toEqual([
            'invoices',
            'expenses',
            'bankAccounts',
            'profitAndLoss',
            'sales',
        ])
    })

    it('draws every shown widget otherwise', () => {
        expect(drawnWidgets(DEFAULT_DASHBOARD_PREFS, false)).toEqual(DEFAULT_DASHBOARD_PREFS.order)
    })

    it('leaves out a hidden widget either way', () => {
        const prefs = { ...DEFAULT_DASHBOARD_PREFS, hidden: ['sales' as const] }
        expect(drawnWidgets(prefs, false)).not.toContain('sales')
        expect(drawnWidgets(prefs, true)).toEqual([
            'invoices',
            'expenses',
            'bankAccounts',
            'profitAndLoss',
        ])
    })

    it('draws nothing when every other widget is hidden and Low stock is hidden by its read', () => {
        const prefs = {
            ...DEFAULT_DASHBOARD_PREFS,
            hidden: DEFAULT_DASHBOARD_PREFS.order.filter(id => id !== 'lowStock'),
        }
        expect(drawnWidgets(prefs, true)).toEqual([])
        expect(drawnWidgets(prefs, false)).toEqual(['lowStock'])
    })
})
