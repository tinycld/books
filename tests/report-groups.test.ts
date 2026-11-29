import { describe, expect, it } from 'vitest'
import { REPORT_GROUPS, reportGroup } from '../tinycld/books/lib/report-groups'
import {
    INVENTORY_VALUATION_DETAIL_SHIPPED_KEY,
    INVENTORY_VALUATION_SUMMARY_SHIPPED_KEY,
    OPEN_PURCHASE_ORDERS_SHIPPED_KEY,
    STOCK_STATUS_SHIPPED_KEY,
} from '../tinycld/books/lib/shipped-reports'

// Inventory-reports spec §2: the group `inventory` comes after `expenses` in the list order.
describe('REPORT_GROUPS', () => {
    it('lists Inventory after Expenses and before Accounting', () => {
        expect(REPORT_GROUPS).toEqual([
            'overview',
            'sales',
            'expenses',
            'inventory',
            'accounting',
            'saved',
        ])
    })
})

describe('the inventory reports', () => {
    it('are in the Inventory group', () => {
        expect(reportGroup(INVENTORY_VALUATION_SUMMARY_SHIPPED_KEY)).toBe('inventory')
        expect(reportGroup(INVENTORY_VALUATION_DETAIL_SHIPPED_KEY)).toBe('inventory')
        expect(reportGroup(STOCK_STATUS_SHIPPED_KEY)).toBe('inventory')
    })

    // Inventory-reports spec §3.4 (Q19): Stock Status replaces Stock by Bin Location, so
    // the map names the old key no more and it falls to the default group.
    it('have no Stock by Bin Location', () => {
        expect(reportGroup('books.stock_by_bin')).toBe(reportGroup('books.some_new_report'))
        expect(reportGroup('books.stock_by_bin')).toBe('accounting')
    })
})

describe('reportGroup', () => {
    it('puts a saved report (no shipped key) in Saved, the last group', () => {
        expect(reportGroup('')).toBe('saved')
        expect(REPORT_GROUPS[REPORT_GROUPS.length - 1]).toBe('saved')
    })

    it('puts a shipped report that is not in the map in Accounting', () => {
        expect(reportGroup('books.some_new_report')).toBe('accounting')
    })

    it('puts the statements with Sales and the 1099s with Expenses', () => {
        expect(reportGroup('books.statement_open_items')).toBe('sales')
        expect(reportGroup('books.form_1099')).toBe('expenses')
    })

    it('puts the Open Purchase Orders with Expenses, beside the Expenses by Vendor', () => {
        expect(reportGroup(OPEN_PURCHASE_ORDERS_SHIPPED_KEY)).toBe(
            reportGroup('books.expenses_by_vendor')
        )
        expect(reportGroup(OPEN_PURCHASE_ORDERS_SHIPPED_KEY)).toBe('expenses')
    })
})
