import { describe, expect, it } from 'vitest'
import vectors from './sales_tax_vectors.json'
import {
    groupPpm,
    MAX_RATE_PPM,
    PPM_PER_PERCENT,
    parseRate,
    ratePercentText,
    taxOf,
} from './sales-tax'

const one = (cents: number, ppm: number) => taxOf([{ rate: 'r', ppm }], cents).total
const partsOf = (ppms: readonly number[]) => ppms.map((ppm, at) => ({ rate: `r${at}`, ppm }))
const LARGEST = Number.MAX_SAFE_INTEGER

// Half away from zero, of exact integers
function exact(cents: number, ppm: number) {
    const amount = BigInt(Math.abs(cents)) * BigInt(ppm)
    const tax = amount / 1_000_000n + (2n * (amount % 1_000_000n) >= 1_000_000n ? 1n : 0n)
    return Number(cents < 0 ? -tax : tax)
}

// A generator with a fixed seed, so that a failure comes again
function numbers(seed: number) {
    let state = seed
    return (below: number) => {
        let value = 0
        for (let round = 0; round < 3; round++) {
            state = (state * 48271) % 2_147_483_647
            value = (value * 2 ** 24 + (state % 2 ** 24)) % below
        }
        return value
    }
}

describe('sales tax', () => {
    it('names the ppm scale', () => {
        expect(PPM_PER_PERCENT).toBe(10_000)
        expect(MAX_RATE_PPM).toBe(1_000_000)
    })

    // A test over an empty list runs nothing and passes
    it.each(['taxOn', 'groupTax', 'parse', 'text'] as const)('has vectors of %s', section => {
        expect(vectors[section].length).toBeGreaterThan(0)
    })

    // `toBe` is `Object.is`, so a -0 fails against a 0
    it.each(vectors.taxOn)('the tax on $cents at $ppm ppm is $tax', ({ cents, ppm, tax }) => {
        expect(one(cents, ppm)).toBe(tax)
        expect(one(-cents, ppm)).toBe(tax === 0 ? 0 : -tax)
    })

    it.each(vectors.groupTax)('a group on $cents is rounded for each rate', vector => {
        const { cents, ppms, taxes } = vector
        const tax = taxOf(partsOf(ppms), cents)
        expect(tax.parts).toEqual(ppms.map((_, at) => ({ rate: `r${at}`, cents: taxes[at] })))
        expect(tax.total).toBe(taxes.reduce((sum, part) => sum + part, 0))
    })

    it('gives the same cents as exact integers for 1,000 amounts', () => {
        const next = numbers(20270101)
        for (let run = 0; run < 1000; run++) {
            const size = run % 2 === 0 ? 1_000_000_000 : LARGEST
            const cents = run % 3 === 0 ? -next(size) : next(size)
            const ppm = next(MAX_RATE_PPM + 1)
            expect([cents, ppm, one(cents, ppm)]).toEqual([cents, ppm, exact(cents, ppm) || 0])
        }
    })

    it.each(vectors.parse)('"$text" is $ppm ppm', ({ text, ppm }) => {
        expect(parseRate(text)).toBe(ppm)
    })

    it.each(vectors.text)('$ppm ppm is "$text"', ({ ppm, text }) => {
        expect(ratePercentText(ppm)).toBe(text)
    })

    it.each([
        [-5, '-0.0005%'],
        [-88750, '-8.875%'],
    ])('keeps the sign of %i ppm', (ppm, text) => {
        expect(ratePercentText(ppm)).toBe(text)
    })

    it.each([1.5, Number.NaN, 2 ** 53])('gives no text of %s ppm', ppm => {
        expect(() => ratePercentText(ppm)).toThrow(RangeError)
    })

    it('sums a group and shows its percent', () => {
        expect(groupPpm([29000, 10000, 48100])).toBe(87100)
        expect(ratePercentText(87100)).toBe('8.71%')
    })

    it.each([0, 1, 7500, 88750, 999999, 1000000])('reads its own text of %i ppm', ppm => {
        expect(parseRate(ratePercentText(ppm))).toBe(ppm)
    })

    it.each([1.5, 2 ** 53, Number.NaN])('takes no amount of %s cents', cents => {
        expect(() => one(cents, 10000)).toThrow(RangeError)
    })

    it.each([-1, 1.5, MAX_RATE_PPM + 1])('takes no rate of %s ppm', ppm => {
        expect(() => one(100, ppm)).toThrow(RangeError)
    })

    it('takes no total past the largest amount', () => {
        expect(() => taxOf(partsOf([MAX_RATE_PPM, MAX_RATE_PPM]), LARGEST)).toThrow(RangeError)
    })
})
