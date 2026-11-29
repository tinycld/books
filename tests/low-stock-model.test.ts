import { describe, expect, it } from 'vitest'
import {
    lowStockFigureLabel,
    lowStockModel,
    lowStockMoreText,
    lowStockRowNote,
} from '../tinycld/books/lib/dashboard-figures'
import {
    LOW_STOCK_MODELS,
    LOW_STOCK_NONE,
    LOW_STOCK_ONE,
    LOW_STOCK_ROW_LIMIT,
    LOW_STOCK_SEVEN,
    LOW_STOCK_TEXTS,
    LOW_STOCK_TWO,
    type LowStockRow,
    REPORT_ITEM_IDS,
} from '../tinycld/books/lib/inventory-reports-fixture'

function lowRow(
    id: string,
    name: string,
    quantity_on_hand: number,
    reorder_point: number,
    quantity_on_po = 0
): LowStockRow {
    return { id, name, quantity_on_hand, reorder_point, quantity_on_po }
}

// Spec §3.5: the count of low items, up to 5 rows furthest below their reorder point first
// (on hand − reorder point, lowest first; then name), and how many are left.
describe('lowStockModel', () => {
    it('gives no row, a count of 0 and no more row for no low item', () => {
        expect(lowStockModel(LOW_STOCK_NONE)).toEqual(LOW_STOCK_MODELS.none)
        expect(lowStockModel(LOW_STOCK_NONE)).toEqual({ count: 0, rows: [], moreCount: 0 })
    })

    it('puts the mailers (−17) above the receipt paper roll (−9)', () => {
        const model = lowStockModel(LOW_STOCK_TWO)
        expect(model).toEqual(LOW_STOCK_MODELS.two)
        expect(model.rows.map(row => row.id)).toEqual([
            REPORT_ITEM_IDS.mailers,
            REPORT_ITEM_IDS.paperRoll,
        ])
        expect(model.count).toBe(2)
        expect(model.moreCount).toBe(0)
    })

    it('counts 7, shows 5 and leaves 2 for the more row', () => {
        const model = lowStockModel(LOW_STOCK_SEVEN)
        expect(model).toEqual(LOW_STOCK_MODELS.seven)
        expect(model.count).toBe(7)
        expect(model.rows).toHaveLength(LOW_STOCK_ROW_LIMIT)
        expect(model.moreCount).toBe(2)
    })

    it('gives the one low item', () => {
        expect(lowStockModel(LOW_STOCK_ONE)).toEqual(LOW_STOCK_MODELS.one)
    })

    it('orders a tie on the distance by name without regard to case', () => {
        const rows = [
            lowRow('prodzebra000001', 'zebra tape', 1, 6),
            lowRow('prodapple000001', 'Apple crates', 2, 7),
            lowRow('prodmango000001', 'mango boxes', 0, 5),
            lowRow('prodbanana00001', 'Banana bags', 3, 8),
        ]
        expect(lowStockModel(rows).rows.map(row => row.name)).toEqual([
            'Apple crates',
            'Banana bags',
            'mango boxes',
            'zebra tape',
        ])
    })

    it('gives the same model whatever the input order', () => {
        const reversed = [...LOW_STOCK_SEVEN].reverse()
        const rotated = [...LOW_STOCK_SEVEN.slice(3), ...LOW_STOCK_SEVEN.slice(0, 3)]
        expect(lowStockModel(reversed)).toEqual(LOW_STOCK_MODELS.seven)
        expect(lowStockModel(rotated)).toEqual(LOW_STOCK_MODELS.seven)
        expect(lowStockModel([...LOW_STOCK_TWO].reverse())).toEqual(LOW_STOCK_MODELS.two)
    })

    it('lists an item whose on hand equals its reorder point (distance 0)', () => {
        const atPoint = lowRow('prodatpoint0001', 'At its point', 10, 10)
        const below = lowRow('prodbelow000001', 'Below its point', 1, 10)
        const model = lowStockModel([atPoint, below])
        expect(model.count).toBe(2)
        expect(model.rows.map(row => row.id)).toEqual(['prodbelow000001', 'prodatpoint0001'])
    })
})

describe('low stock texts', () => {
    it('labels the figure in the singular for 1 and in the plural otherwise', () => {
        expect(lowStockFigureLabel(1)).toBe('item at or below its reorder point')
        expect(lowStockFigureLabel(1)).toBe(LOW_STOCK_TEXTS.figureOne)
        expect(lowStockFigureLabel(0)).toBe('items at or below their reorder point')
        expect(lowStockFigureLabel(2)).toBe('items at or below their reorder point')
        expect(lowStockFigureLabel(2)).toBe(LOW_STOCK_TEXTS.figureMany)
    })

    it('words the more row for 1 and for more', () => {
        expect(lowStockMoreText(1)).toBe('1 more item')
        expect(lowStockMoreText(2)).toBe('2 more items')
    })

    it('adds the quantity on PO to the note only when it is above 0', () => {
        const row = lowRow('prodnote0000001', 'Note item', 3, 25)
        expect(lowStockRowNote(row)).toBe('Reorder at 25')
        expect(lowStockRowNote({ ...row, quantity_on_po: 6 })).toBe('Reorder at 25 · 6 on PO')
    })
})
