import { describe, expect, it } from 'vitest'
import { REPORT_GROUPS, reportGroup } from '../tinycld/books/lib/report-groups'
import {
    INVENTORY_VALUATION_DETAIL_SHIPPED_KEY,
    INVENTORY_VALUATION_SUMMARY_SHIPPED_KEY,
    OPEN_PURCHASE_ORDERS_SHIPPED_KEY,
    STOCK_BY_BIN_SHIPPED_KEY,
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

    it('puts the Stock by Bin Location with Expenses, beside the Open Purchase Orders', () => {
        expect(reportGroup(STOCK_BY_BIN_SHIPPED_KEY)).toBe('expenses')
    })
})
