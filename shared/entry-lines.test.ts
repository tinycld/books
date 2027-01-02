import { describe, expect, it } from 'vitest'
import {
    createLineSums,
    dropBlankLines,
    type EntryFormLine,
    formIndexOfLine,
    isBlankLine,
    linePlan,
    moveLine,
    nextCell,
    sumLines,
} from './entry-lines'

const parse = (text: string) => (/^\d+$/.test(text) ? Number(text) : null)

const line = (id: string, values: Partial<EntryFormLine> = {}): EntryFormLine => ({
    id,
    account: '',
    debit: '',
    credit: '',
    memo: '',
    ...values,
})

const row = (id: string, position: number, debit = 1) => ({
    id,
    position,
    account: 'a',
    debit,
    credit: 0,
    memo: '',
})

describe('lines of the form', () => {
    it('is blank only with no value', () => {
        expect(isBlankLine(line('1'))).toBe(true)
        expect(isBlankLine(line('1', { memo: ' ' }))).toBe(true)
        expect(isBlankLine(line('1', { debit: '0' }))).toBe(false)
        expect(dropBlankLines([line('1'), line('2', { account: 'a' })]).map(l => l.id)).toEqual([
            '2',
        ])
    })

    it('sums both sides and says when they differ', () => {
        const totals = sumLines([line('1', { debit: '5' }), line('2', { credit: '3' })], parse)
        expect(totals).toMatchObject({ debits: 5, credits: 3, difference: 2, isBalanced: false })
    })

    it('keeps a bad or a negative text out of the sums', () => {
        const totals = sumLines([line('1', { debit: 'x' }), line('2', { credit: '3' })], parse)
        expect(totals).toMatchObject({ debits: 0, credits: 3, hasInvalid: true })
    })

    it('says when a side is above what a number holds', () => {
        const big = String(Number.MAX_SAFE_INTEGER)
        const totals = sumLines([line('1', { debit: big }), line('2', { debit: '1' })], parse)
        expect(totals).toMatchObject({ isTooLarge: true, isBalanced: false, debits: 0 })
    })

    it('moves a line and keeps the list at its ends', () => {
        expect(moveLine([1, 2, 3], 0, 1)).toEqual([2, 1, 3])
        expect(moveLine([1, 2, 3], 0, -1)).toEqual([1, 2, 3])
    })

    it('walks the cells of a line and then the next line', () => {
        expect(nextCell(0, 'account')).toEqual({ index: 0, column: 'debit' })
        expect(nextCell(0, 'memo')).toEqual({ index: 1, column: 'account' })
    })

    it('finds the form line of the line that the server counts', () => {
        const lines = [line('1'), line('2', { account: 'a' }), line('3', { account: 'b' })]
        expect(formIndexOfLine(lines, 2)).toBe(2)
        expect(formIndexOfLine(lines, 3)).toBe(-1)
    })
})

describe('the kept sums', () => {
    const lines = [
        line('a', { account: 'x', debit: '5' }),
        line('b', { account: 'y', credit: '5' }),
        line('c'),
    ]

    it('counts the typed lines and the lines with an amount', () => {
        const sums = createLineSums(parse)
        sums.reset(lines)
        expect(sums.read()).toMatchObject({ count: 2, withAmount: 2, debits: 5, credits: 5 })
    })

    it('gives after a change of one line what a new count of all lines gives', () => {
        const sums = createLineSums(parse)
        sums.reset(lines)
        const changed = line('b', { account: 'y', credit: 'x' })
        sums.change(1, changed)
        expect(sums.read()).toMatchObject({ credits: 0, hasInvalid: true, withAmount: 1 })
        sums.change(1, line('b', { account: 'y', credit: '7' }))
        expect(sums.read()).toMatchObject({ credits: 7, hasInvalid: false, difference: 2 })
    })

    it('tells a listener of each change', () => {
        const sums = createLineSums(parse)
        let calls = 0
        const stop = sums.subscribe(() => {
            calls += 1
        })
        sums.reset(lines)
        sums.change(2, line('c', { memo: 'm' }))
        stop()
        sums.reset(lines)
        expect(calls).toBe(2)
    })
})

describe('the writes of a save', () => {
    it('writes only the lines that differ', () => {
        const saved = [row('a', 0), row('b', 1), row('c', 2)]
        const plan = linePlan(saved, [row('a', 0), row('c', 1), row('d', 2)])
        expect(plan.inserts.map(r => r.id)).toEqual(['d'])
        expect(plan.updates.map(r => r.id)).toEqual(['c'])
        expect(plan.removes).toEqual(['b'])
    })

    it('writes nothing for the same lines', () => {
        const plan = linePlan([row('a', 0)], [row('a', 0)])
        expect(plan).toEqual({ inserts: [], updates: [], removes: [] })
    })
})
