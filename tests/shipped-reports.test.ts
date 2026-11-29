import { parseViewOptions } from '@tinycld/core/reports/lib/view-url'
import { describe, expect, it } from 'vitest'
import { countSheetParams } from '~/tinycld/books/lib/bin-list'
import { BIN_IDS } from '~/tinycld/books/lib/inventory-adjust-fixture'
import {
    BUBBLE_MAILERS,
    STOCK_STATUS_PARAMS,
    VALUATION_DETAIL_PARAMS,
} from '~/tinycld/books/lib/inventory-reports-fixture'
import * as shippedReports from '~/tinycld/books/lib/shipped-reports'
import {
    INVENTORY_VALUATION_DETAIL_SHIPPED_KEY,
    INVENTORY_VALUATION_SUMMARY_SHIPPED_KEY,
    OPEN_PURCHASE_ORDERS_SHIPPED_KEY,
    RECONCILIATION_REPORT_SHIPPED_KEY,
    reportParamQuery,
    STOCK_STATUS_SHIPPED_KEY,
    valuationDetailParams,
} from '~/tinycld/books/lib/shipped-reports'

// Reconciliation report spec §4 "Reads" (the report link): the finished summary links the
// shipped report with each param written as core's view URL reads it.
describe('reportParamQuery', () => {
    it("writes each param under core's view-URL key", () => {
        expect(reportParamQuery({ statement: 'abc' })).toEqual({ 'p-statement': 'abc' })
    })

    it('gives no query for no params', () => {
        expect(reportParamQuery({})).toEqual({})
    })

    // Core writes a multi-pick as a JSON list (view-url.ts encodeParamValue) and reads it
    // only so; a bare id is refused and the report runs with its default.
    it('writes a list value as a JSON list, as core writes a multi-pick', () => {
        expect(reportParamQuery({ bins: [BIN_IDS.aisle3] })).toEqual({
            'p-bins': JSON.stringify([BIN_IDS.aisle3]),
        })
        expect(reportParamQuery({ bins: [BIN_IDS.aisle3] })['p-bins']).toBe(`["${BIN_IDS.aisle3}"]`)
    })

    it('keeps a string value as given beside a list value', () => {
        expect(reportParamQuery({ statement: 'abc', bins: [BIN_IDS.aisle3] })).toEqual({
            'p-statement': 'abc',
            'p-bins': `["${BIN_IDS.aisle3}"]`,
        })
    })
})

// Inventory-reports spec §3.4 "Bin locations tab": the Count sheet links open Stock Status
// with View = Count sheet, Order = Bin and, from a bin row, that bin picked. The params as
// the fixture holds them (STOCK_STATUS_PARAMS, equal to server/testdata/stock_status_spec.json).
describe('the Count sheet links', () => {
    it("are read by core's report view as the Count sheet in the Bin order", () => {
        const search = reportParamQuery(countSheetParams())
        const params = parseViewOptions(STOCK_STATUS_PARAMS, search).params
        expect(params.view).toEqual({ kind: 'choice', values: ['count'] })
        expect(params.order).toEqual({ kind: 'choice', values: ['bin'] })
        expect(params.bins).toBeUndefined()
    })

    it("are read by core's report view with a row's bin picked", () => {
        const search = reportParamQuery(countSheetParams(BIN_IDS.aisle3))
        expect(parseViewOptions(STOCK_STATUS_PARAMS, search).params.bins).toEqual({
            kind: 'choice',
            values: [BIN_IDS.aisle3],
        })
    })
})

// Purchase-orders spec §3.10: the Purchase orders tab and the Vendors list link the
// shipped Open Purchase Orders by the key server/report_purchase_orders.go registers.
describe('OPEN_PURCHASE_ORDERS_SHIPPED_KEY', () => {
    it("is the server's shipped key", () => {
        expect(OPEN_PURCHASE_ORDERS_SHIPPED_KEY).toBe('books.open_purchase_orders')
    })
})

// Inventory-reports spec §3.4 (Q19): Stock Status replaces Stock by Bin Location, so its
// key and Bin param name are gone.
describe('Stock by Bin Location', () => {
    it('has no key and no Bin param name any more', () => {
        expect(Object.keys(shippedReports)).not.toContain('STOCK_BY_BIN_SHIPPED_KEY')
        expect(Object.keys(shippedReports)).not.toContain('STOCK_BY_BIN_BINS_PARAM')
        expect(Object.values(shippedReports)).not.toContain('books.stock_by_bin')
    })
})

// Inventory-reports spec §2: the Reports menu, the item page and the dashboard link the
// three shipped inventory reports by the keys server/report_inventory_valuation.go and
// server/report_stock_status.go register.
describe('the inventory report keys', () => {
    it("are the server's shipped keys", () => {
        expect(INVENTORY_VALUATION_SUMMARY_SHIPPED_KEY).toBe('books.inventory_valuation_summary')
        expect(INVENTORY_VALUATION_DETAIL_SHIPPED_KEY).toBe('books.inventory_valuation_detail')
        expect(STOCK_STATUS_SHIPPED_KEY).toBe('books.stock_status')
    })
})

// Inventory-reports spec §2: the item page's "Valuation detail" opens the Detail with the
// item picked.
describe('valuationDetailParams', () => {
    it('picks the item in the Item param', () => {
        expect(valuationDetailParams('x')).toEqual({ items: ['x'] })
    })

    it("is read by core's report view with the item picked", () => {
        const search = reportParamQuery(valuationDetailParams(BUBBLE_MAILERS.id))
        expect(parseViewOptions(VALUATION_DETAIL_PARAMS, search).params.items).toEqual({
            kind: 'choice',
            values: [BUBBLE_MAILERS.id],
        })
    })
})

describe('RECONCILIATION_REPORT_SHIPPED_KEY', () => {
    it("is the server's shipped key", () => {
        expect(RECONCILIATION_REPORT_SHIPPED_KEY).toBe('books.reconciliation_report')
    })
})
