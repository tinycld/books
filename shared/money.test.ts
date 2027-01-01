import { describe, expect, it } from 'vitest'
import {
    centsToText,
    formatMinor,
    isWellFormedMoney,
    MAX_LINE_AMOUNT,
    MAX_TOTAL,
    parseMoney,
    roundHalfAwayFromZero,
} from './money'

// The texts that the client makes for the currency of a book
const USD = ['USD', '$']

describe('money limits', () => {
    it('stores totals up to 2^53-1', () => {
        expect(MAX_TOTAL).toBe(2 ** 53 - 1)
    })

    it('has a line limit below the total limit', () => {
        expect(MAX_LINE_AMOUNT).toBe(10 ** 15)
        expect(MAX_LINE_AMOUNT).toBeLessThan(MAX_TOTAL)
    })

    it('accepts the largest storable amount and rejects one cent more', () => {
        expect(parseMoney('90071992547409.91', [])).toBe(9007199254740991)
        expect(parseMoney('-90071992547409.91', [])).toBe(-9007199254740991)
        expect(parseMoney('90071992547409.92', [])).toBeNull()
        expect(parseMoney('-90071992547409.92', [])).toBeNull()
        expect(parseMoney('999999999999999.99', [])).toBeNull()
    })

    it.each([
        ['9999999999999.99', 999_999_999_999_999],
        ['10000000000000.00', 1_000_000_000_000_000],
        ['10000000000000.01', 1_000_000_000_000_001],
        ['90071992547409.90', 9007199254740990],
    ])('reads %s to the cent', (text, cents) => expect(parseMoney(text, [])).toBe(cents))

    it('refuses a third decimal near the limit, and does not round it', () => {
        expect(parseMoney('10000000000000.0025', [])).toBeNull()
        expect(parseMoney('90071992547409.905', [])).toBeNull()
    })

    it('gives the same result as a BigInt calculation for 10,000 amounts', () => {
        const random = seededRandom(20270101)
        const wrong: string[] = []
        for (let index = 0; index < 10_000; index++) {
            // Up to twice the limit, so that about half of the amounts are above it
            const cents = (random() * BigInt(MAX_TOTAL) * 2n) >> 64n
            const text = `${cents / 100n}.${String(cents % 100n).padStart(2, '0')}`
            const expected = cents > BigInt(MAX_TOTAL) ? null : Number(cents)
            if (parseMoney(text, []) !== expected) wrong.push(text)
        }
        expect(wrong).toEqual([])
    })

    it('tells a too large amount from malformed text', () => {
        expect(isWellFormedMoney('90071992547409.92', [])).toBe(true)
        expect(isWellFormedMoney('abc', [])).toBe(false)
        expect(isWellFormedMoney(' 5 ', [])).toBe(true)
        expect(isWellFormedMoney('€5', USD)).toBe(false)
    })

    it('writes the largest amounts so that they parse back', () => {
        expect(centsToText(MAX_TOTAL)).toBe('90,071,992,547,409.91')
        expect(parseMoney(centsToText(MAX_TOTAL), [])).toBe(MAX_TOTAL)
        expect(parseMoney(centsToText(-MAX_TOTAL), [])).toBe(-MAX_TOTAL)
    })
})

// xorshift64: the same 64-bit values on each run
function seededRandom(seed: number) {
    let state = BigInt(seed)
    return () => {
        state ^= BigInt.asUintN(64, state << 13n)
        state ^= state >> 7n
        state ^= BigInt.asUintN(64, state << 17n)
        return state
    }
}

describe('formatMinor', () => {
    it.each<[number | string, string]>([
        [0, '0.00'],
        [5, '0.05'],
        [123456, '1234.56'],
        [-1, '-0.01'],
        [-1050, '-10.50'],
        // A sum of a draft can be above what a number holds
        ['10000000000000000000', '100000000000000000.00'],
    ])('writes %s with two decimals and no groups', (amount, text) => {
        expect(formatMinor(amount)).toBe(text)
    })
})

describe('centsToText', () => {
    it.each([
        [0, '0.00'],
        [5, '0.05'],
        [-5, '-0.05'],
        [123456, '1,234.56'],
    ])('writes %d as %s', (cents, text) => expect(centsToText(cents)).toBe(text))
})

describe('parseMoney', () => {
    it.each([
        ['1,234.50', 123450],
        ['1,234,567.89', 123456789],
        ['-12.50', -1250],
        ['  5  ', 500],
        ['\t5\n', 500],
        ['007', 700],
        ['(12.50)', -1250],
        [' (1,234.50) ', -123450],
    ])('parses %j with no mark', (text, cents) => expect(parseMoney(text, [])).toBe(cents))

    it.each<[string, string[], number]>([
        ['$5', USD, 500],
        ['-$5', USD, -500],
        ['$1,234.50', USD, 123450],
        ['-$5.00', USD, -500],
        ['12', USD, 1200],
        ['($5.00)', USD, -500],
        ['USD\u00a05', USD, 500],
        ['-USD 5', USD, -500],
        ['5 USD', USD, 500],
        ['\u20ac5', ['EUR', '\u20ac'], 500],
        ['-\u20ac5', ['EUR', '\u20ac'], -500],
        ['5 EUR', ['EUR', '\u20ac'], 500],
        ['\u00a35', ['GBP', '\u00a3'], 500],
        ['CA$5', ['CAD', 'CA$'], 500],
        ['CHF\u00a05', ['CHF'], 500],
        ['5\u202fCHF', ['CHF'], 500],
        ['CN\u00a5123.45', ['CNY', 'CN\u00a5'], 12345],
    ])('parses %j with the marks %j', (text, marks, cents) =>
        expect(parseMoney(text, marks)).toBe(cents))

    it.each<[string, string[]]>([
        ['\u20ac5', USD],
        ['5 EUR', USD],
        ['EUR 5', USD],
        ['12 EUR', USD],
        ['EUR 12', USD],
        ['\u20ac12', USD],
        ['AAA 1 BBB', USD],
        ['$12 USD', USD],
        ['USD    1.00', USD],
        ['USD5', USD],
        ['ABC\u20ac5', USD],
        ['US$ 5', USD],
        ['-$ 5', USD],
        ['CA$5', USD],
        ['$12', ['EUR', '\u20ac']],
        ['12 USD', ['EUR', '\u20ac']],
        ['\u00a5123.45', ['CNY', 'CN\u00a5']],
        ['$5', []],
        ['USD 5', []],
    ])('rejects %j with the marks %j', (text, marks) => expect(parseMoney(text, marks)).toBeNull())

    it.each([
        '',
        '-',
        '$',
        '$-5',
        '-$ 5',
        '$ -5',
        '+5',
        'abc',
        '.50',
        '1.',
        '1.005',
        '1,23',
        '1,2,3',
        '0,001',
        '1 2 3',
        '1 000',
        '$$5',
        'USD5',
        '\u20ac-5',
        'ABC\u20ac5',
        'US$ 5',
        '()',
        '(5',
        '5)',
        '(-5)',
        '-(5)',
        '$(5)',
        '((5))',
    ])('rejects %j', text => expect(parseMoney(text, USD)).toBeNull())

    it('parses -0 and (0) as positive zero', () => {
        expect(Object.is(parseMoney('-0', []), 0)).toBe(true)
        expect(Object.is(parseMoney('(0)', []), 0)).toBe(true)
    })
})

describe('roundHalfAwayFromZero', () => {
    it('rounds half away from zero, with float noise rounded away', () => {
        expect(roundHalfAwayFromZero(2.5)).toBe(3)
        expect(roundHalfAwayFromZero(-2.5)).toBe(-3)
        expect(roundHalfAwayFromZero(10.005 * 100)).toBe(1001)
    })

    it.each([
        999_999_999_999_999,
        1_000_000_000_000_000,
        1_000_000_000_000_001,
        9007199254740990,
        MAX_TOTAL,
    ])('does not change the whole number %d', value => {
        expect(roundHalfAwayFromZero(value)).toBe(value)
        expect(roundHalfAwayFromZero(-value)).toBe(-value)
    })

    it('does not round up a fraction below one half of a large number', () => {
        // A float holds both sums exactly: its step at 10^15 is 1/8
        const large = 1_000_000_000_000_000
        expect(roundHalfAwayFromZero(large + 0.375)).toBe(large)
        expect(roundHalfAwayFromZero(large + 0.5)).toBe(large + 1)
    })
})
