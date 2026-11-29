import { CELL_PADDING, measureColumns } from '@tinycld/core/reports/lib/column-measure'
import { DEFAULT_DISPLAY } from '@tinycld/core/reports/lib/format'
import { visibleRows } from '@tinycld/core/reports/lib/rows'
import {
    type Block,
    FLAT_LEVELS,
    fitTable,
    type LineLayout,
} from '@tinycld/core/reports/lib/table-lines'
import { textWidth } from '@tinycld/core/reports/lib/text-width'
import type { ResultRow, RunResult } from '@tinycld/core/reports/lib/types'
import { describe, expect, it } from 'vitest'
import {
    BUBBLE_MAILERS,
    REPORT_ITEM_IDS,
    REPORT_VENDORS,
    STOCK_STATUS_DISPLAY,
    stockStatusResult,
} from '~/tinycld/books/lib/inventory-reports-fixture'

// The Stock Status rows laid out by core's own table code (measureColumns + fitTable, as
// core useTableLayout does) with the display the report ships with. The widths a cap
// gives one arrangement must not take room from a column in another one.

const CELL_TEXT = { size: 'sm', weight: 'normal' } as const
const LONG_BIN = 'Back stockroom, top shelf, left side'
const LONG_VENDOR = REPORT_VENDORS.cleaning.name

function fit(result: RunResult, width: number) {
    const rows = visibleRows(result.rows, null, result.columns)
    const measures = measureColumns({
        columns: result.columns,
        rows,
        format: DEFAULT_DISPLAY,
        levels: FLAT_LEVELS,
        fits: STOCK_STATUS_DISPLAY.columns,
    })
    const fitted = fitTable({
        columns: result.columns,
        width,
        layouts: STOCK_STATUS_DISPLAY.layouts ?? [],
        levels: FLAT_LEVELS,
        measures,
        oneLine: STOCK_STATUS_DISPLAY.oneLine,
    })
    return { ...fitted, measures }
}

// The px width core gives a column: the one-line width, or its side part's width.
function widthOf(layout: LineLayout, col: string): number | undefined {
    if (layout.kind === 'one-line') return layout.widths[col]
    return blockWidth(layout.root, col)
}

function blockWidth(block: Block, col: string): number | undefined {
    if (block.kind === 'stack') {
        for (const part of block.parts) {
            const found = blockWidth(part, col)
            if (found !== undefined) return found
        }
        return undefined
    }
    if (block.kind !== 'side') return undefined
    for (const part of block.parts) {
        if (part.block.kind === 'cell' && part.block.col === col) return part.width
        const found = blockWidth(part.block, col)
        if (found !== undefined) return found
    }
    return undefined
}

// The side block (one line) that holds a column.
function lineOf(block: Block, col: string): Extract<Block, { kind: 'side' }> | undefined {
    if (block.kind === 'stack') {
        for (const part of block.parts) {
            const found = lineOf(part, col)
            if (found) return found
        }
        return undefined
    }
    if (block.kind !== 'side') return undefined
    return block.parts.some(part => part.block.kind === 'cell' && part.block.col === col)
        ? block
        : undefined
}

// The lines a cell's text takes at a cell width, words kept whole, as a wrapping cell
// draws it (px-3 on both sides).
function wrappedLines(text: string, cellWidth: number): number {
    const room = cellWidth - CELL_PADDING
    let lines = 1
    let line = ''
    for (const word of text.split(/\s+/)) {
        const next = line ? `${line} ${word}` : word
        if (line && textWidth(next, CELL_TEXT) > room) {
            lines += 1
            line = word
            continue
        }
        line = next
    }
    return lines
}

// The first row's bin is the long bin name.
function withLongBin(result: RunResult): RunResult {
    const rows = result.rows.map(
        (row, i): ResultRow => (i === 0 ? { ...row, cells: { ...row.cells, bin: LONG_BIN } } : row)
    )
    return { ...result, rows }
}

const productOf = (row: ResultRow) => row.open?.replace('books/products/', '')

// The e2e seed's rows: only the mailers have a preferred vendor, and the inactive
// reference item is not seeded.
function withSeedVendors(result: RunResult): RunResult {
    const rows = result.rows
        .filter(row => productOf(row) !== REPORT_ITEM_IDS.oldLabels)
        .map(
            (row): ResultRow =>
                productOf(row) === BUBBLE_MAILERS.id
                    ? row
                    : { ...row, cells: { ...row.cells, vendor: null } }
        )
    return { ...result, rows }
}

describe('Stock Status layout through core table-lines', () => {
    it('gives a long bin name its whole room in the Count sheet at 956 px, label at its least width or more', () => {
        const result = withLongBin(stockStatusResult({ view: 'count', order: 'bin' }))
        const { layout, source, measures } = fit(result, 956)
        expect(source).toBe('one-line')
        const bin = widthOf(layout, 'bin') ?? 0
        const clamp = layout.lines?.bin ?? 1
        expect(wrappedLines(LONG_BIN, bin)).toBeLessThanOrEqual(clamp)
        expect(widthOf(layout, 'name')).toBeGreaterThanOrEqual(measures.name?.min ?? 0)
    })

    it('gives Bin more than 117 px on its own line of the phone Count sheet (374 px)', () => {
        const result = withLongBin(stockStatusResult({ view: 'count', order: 'bin' }))
        const { layout, source } = fit(result, 374)
        expect(source).toBe('mobile')
        expect(widthOf(layout, 'bin')).toBeGreaterThan(117)
    })

    it('does not cut a long vendor name on phone line 4 where the line has room (444 px)', () => {
        const result = stockStatusResult()
        expect(wrappedLines(LONG_VENDOR, 209 + CELL_PADDING)).toBeGreaterThan(2)
        expect(result.rows.some(row => row.cells.vendor === LONG_VENDOR)).toBe(true)
        const { layout, source, measures } = fit(result, 444)
        expect(source).toBe('mobile')
        if (layout.kind !== 'blocks') throw new Error('expected the phone arrangement')
        const line = lineOf(layout.root, 'vendor')
        const lineWidth = (line?.parts ?? []).reduce((total, part) => total + (part.width ?? 0), 0)
        // The room the line has for the vendor: all of it but Reorder point's natural
        // width (its figure and its heading on one line). The name on one line is its
        // text plus padding.
        const room = lineWidth - (measures.reorder_point?.natural ?? 0)
        const wholeName = textWidth(LONG_VENDOR, CELL_TEXT) + CELL_PADDING
        expect(widthOf(layout, 'vendor')).toBeGreaterThanOrEqual(Math.min(wholeName, room))
    })

    it('keeps the tablet Stock status line 1 at 6/2/4 tracks (700 px) with the seed names', () => {
        const { layout, source } = fit(withSeedVendors(stockStatusResult()), 700)
        expect(source).toBe('tablet')
        expect({
            name: widthOf(layout, 'name'),
            bin: widthOf(layout, 'bin'),
            vendor: widthOf(layout, 'vendor'),
        }).toEqual({ name: 350, bin: 117, vendor: 233 })
    })

    it('keeps the tablet Stock status line 1 at 6/2/4 tracks (700 px) with a long vendor name', () => {
        const result = stockStatusResult()
        expect(result.rows.some(row => row.cells.vendor === LONG_VENDOR)).toBe(true)
        const { layout, source } = fit(result, 700)
        expect(source).toBe('tablet')
        expect({
            name: widthOf(layout, 'name'),
            bin: widthOf(layout, 'bin'),
            vendor: widthOf(layout, 'vendor'),
        }).toEqual({ name: 350, bin: 117, vendor: 233 })
    })
})
