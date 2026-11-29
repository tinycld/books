import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ParamDef, ReportSpec } from '@tinycld/core/reports/lib/spec'
import type { ResultColumn } from '@tinycld/core/reports/lib/types'
import { describe, expect, it } from 'vitest'
import type { StockMoveRecord } from '~/tinycld/books/lib/inventory-adjust-fixture'
import {
    BUBBLE_MAILERS,
    COUNT_SHEET_COLUMNS,
    compareNatural,
    LOW_STOCK_WORDS,
    moveOpenPath,
    moveTransaction,
    reportItemLabel,
    STOCK_STATUS_COLUMNS,
    STOCK_STATUS_DESCRIPTION,
    STOCK_STATUS_DISPLAY,
    STOCK_STATUS_EMPTY,
    STOCK_STATUS_PARAMS,
    STOCK_STATUS_TITLE,
    VALUATION_DETAIL_COLUMNS,
    VALUATION_DETAIL_DESCRIPTION,
    VALUATION_DETAIL_DISPLAY,
    VALUATION_DETAIL_EMPTY,
    VALUATION_DETAIL_PARAMS,
    VALUATION_DETAIL_TITLE,
    VALUATION_SUMMARY_COLUMNS,
    VALUATION_SUMMARY_DESCRIPTION,
    VALUATION_SUMMARY_DISPLAY,
    VALUATION_SUMMARY_EMPTY,
    VALUATION_SUMMARY_PARAMS,
    VALUATION_SUMMARY_TITLE,
} from '~/tinycld/books/lib/inventory-reports-fixture'
import { STOCK_STATUS_SHIPPED_KEY } from '~/tinycld/books/lib/shipped-reports'

// The Go shipped reports (server/report_inventory_valuation.go) and this fixture hold the
// same texts, params, columns and display. Both are compared with
// server/testdata/inventory_valuation_specs.json (the Go test reads it too), so a value
// changed on one side only fails one of the two tests.

type SpecParam = {
    id: string
    type: string
    label: string
    header?: string
    default?: unknown
    options?: { value: string; label: string }[]
}

type SpecEntry = {
    key: string
    title: string
    description: string
    emptyText: string
    params: SpecParam[]
    columns: { id: string; label: string }[]
    display: NonNullable<ReportSpec['display']>
}

type SpecsFile = { summary: SpecEntry; detail: SpecEntry }

const testdata = (name: string) => join(__dirname, '..', 'server', 'testdata', name)

const specsFile: SpecsFile = JSON.parse(
    readFileSync(testdata('inventory_valuation_specs.json'), 'utf8')
)

// The part of a param the shared file pins: id, type, label, header, default and options.
function paramShape(param: ParamDef): SpecParam {
    const shape: SpecParam = { id: param.id, type: param.type, label: param.label ?? '' }
    if (param.header !== undefined) shape.header = param.header
    if (param.default !== undefined) shape.default = param.default
    if (param.options !== undefined) {
        shape.options = param.options.map(option => ({
            value: String(option.value),
            label: option.label,
        }))
    }
    return shape
}

const columnShape = (column: ResultColumn) => ({ id: column.id, label: column.label })

describe('Inventory Valuation Summary fixture against the shared spec file', () => {
    const file = specsFile.summary

    it('has the title, description and empty text the report ships with', () => {
        expect(VALUATION_SUMMARY_TITLE).toBe(file.title)
        expect(VALUATION_SUMMARY_DESCRIPTION).toBe(file.description)
        expect(VALUATION_SUMMARY_EMPTY).toBe(file.emptyText)
    })

    it('has the param ids, labels, defaults and option values the report ships with', () => {
        expect(VALUATION_SUMMARY_PARAMS.map(paramShape)).toEqual(file.params)
    })

    it('has the column ids and labels the report ships with', () => {
        expect(VALUATION_SUMMARY_COLUMNS.map(columnShape)).toEqual(file.columns)
    })

    it('draws the rows with the display the report ships with', () => {
        expect(VALUATION_SUMMARY_DISPLAY).toEqual(file.display)
    })
})

describe('Inventory Valuation Detail fixture against the shared spec file', () => {
    const file = specsFile.detail

    it('has the title, description and empty text the report ships with', () => {
        expect(VALUATION_DETAIL_TITLE).toBe(file.title)
        expect(VALUATION_DETAIL_DESCRIPTION).toBe(file.description)
        expect(VALUATION_DETAIL_EMPTY).toBe(file.emptyText)
    })

    it('has the param ids, labels, defaults and option values the report ships with', () => {
        expect(VALUATION_DETAIL_PARAMS.map(paramShape)).toEqual(file.params)
    })

    it('has the column ids and labels the report ships with', () => {
        expect(VALUATION_DETAIL_COLUMNS.map(columnShape)).toEqual(file.columns)
    })

    it('draws the rows with the display the report ships with', () => {
        expect(VALUATION_DETAIL_DISPLAY).toEqual(file.display)
    })
})

// The Go shipped Stock Status (server/report_stock_status.go) and this fixture hold the
// same texts, params, columns of each view and display: both are compared with
// server/testdata/stock_status_spec.json (TestStockStatusMatchesSharedSpecFile reads it).
type StockStatusFile = Omit<SpecEntry, 'columns'> & {
    lowStockWords: string
    columns: { id: string; label: string }[]
    countSheetColumns: { id: string; label: string }[]
}

const stockStatusFile: StockStatusFile = JSON.parse(
    readFileSync(testdata('stock_status_spec.json'), 'utf8')
)

describe('Stock Status fixture against the shared spec file', () => {
    it('has the key the report ships with', () => {
        expect(stockStatusFile.key).toBe(STOCK_STATUS_SHIPPED_KEY)
    })

    it('has the title, description, empty text and low words the report ships with', () => {
        expect(STOCK_STATUS_TITLE).toBe(stockStatusFile.title)
        expect(STOCK_STATUS_DESCRIPTION).toBe(stockStatusFile.description)
        expect(STOCK_STATUS_EMPTY).toBe(stockStatusFile.emptyText)
        expect(LOW_STOCK_WORDS).toBe(stockStatusFile.lowStockWords)
    })

    it('has the param ids, labels, headers, defaults and option values the report ships with', () => {
        expect(STOCK_STATUS_PARAMS.map(paramShape)).toEqual(stockStatusFile.params)
        expect(STOCK_STATUS_PARAMS.map(param => param.id)).toEqual([
            'view',
            'show',
            'bins',
            'vendors',
            'order',
        ])
    })

    it('has the column ids and labels of each view the report ships with', () => {
        expect(STOCK_STATUS_COLUMNS.map(columnShape)).toEqual(stockStatusFile.columns)
        expect(COUNT_SHEET_COLUMNS.map(columnShape)).toEqual(stockStatusFile.countSheetColumns)
        expect(COUNT_SHEET_COLUMNS.map(column => column.id)).toEqual([
            'name',
            'bin',
            'in_bin',
            'counted',
        ])
    })

    it('draws the rows with the display the report ships with', () => {
        expect(STOCK_STATUS_DISPLAY).toEqual(stockStatusFile.display)
    })
})

// Spec §4 Seed: the one low Inventory item the seed adds.
describe('BUBBLE_MAILERS', () => {
    it('is low: 8 on hand at a reorder point of 25', () => {
        expect(BUBBLE_MAILERS.quantity_on_hand).toBe(8)
        expect(BUBBLE_MAILERS.reorder_point).toBe(25)
        expect(BUBBLE_MAILERS.low_stock).toBe(true)
        expect(BUBBLE_MAILERS.quantity_on_hand).toBeLessThanOrEqual(BUBBLE_MAILERS.reorder_point)
    })

    it('opens with 8 units worth 1,920 cents', () => {
        expect(BUBBLE_MAILERS.opening_quantity).toBe(8)
        expect(BUBBLE_MAILERS.opening_value).toBe(1_920)
    })
})

// The rules that live in Go and in this fixture, through the shared case file
// server/testdata/inventory_report_rules.json (TestInventoryReportRulesSharedCases reads it
// too).

type LabelCase = { case: string; code: string; name: string; inactive: boolean; label: string }
type MoveCase = {
    case: string
    kind: string
    source: string
    document: string
    documentNumber: string
    transaction?: string
    open: string | null
}
type NaturalCase = { case: string; before?: string; after?: string; same?: [string, string] }
type RulesFile = { labels: LabelCase[]; moves: MoveCase[]; natural: NaturalCase[] }

const rules: RulesFile = JSON.parse(readFileSync(testdata('inventory_report_rules.json'), 'utf8'))

function moveOf(c: MoveCase): StockMoveRecord {
    return {
        id: 'smovrulecase001',
        product: BUBBLE_MAILERS.id,
        date: '2026-11-03',
        seq: 1,
        kind: c.kind as StockMoveRecord['kind'],
        source: c.source,
        document: c.document,
        quantity: 1,
        value: 240,
        quantity_after: 1,
        value_after: 240,
        bin: '',
        document_number: c.documentNumber,
    }
}

describe('reportItemLabel against the shared rule cases', () => {
    it.each(rules.labels)('$case', c => {
        expect(reportItemLabel({ code: c.code, name: c.name, inactive: c.inactive })).toBe(c.label)
    })
})

describe('moveTransaction against the shared rule cases', () => {
    it.each(rules.moves.filter(c => c.transaction !== undefined))('$case', c => {
        expect(moveTransaction(moveOf(c))).toBe(c.transaction)
    })
})

describe('moveOpenPath against the shared rule cases', () => {
    it.each(rules.moves)('$case', c => {
        expect(moveOpenPath(moveOf(c)) ?? null).toBe(c.open)
    })
})

describe('compareNatural against the shared rule cases', () => {
    it.each(rules.natural)('$case', c => {
        if (c.same) {
            expect(compareNatural(c.same[0], c.same[1])).toBe(0)
            return
        }
        expect(compareNatural(c.before ?? '', c.after ?? '')).toBeLessThan(0)
        expect(compareNatural(c.after ?? '', c.before ?? '')).toBeGreaterThan(0)
    })
})
