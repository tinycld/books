import { describe, expect, it } from 'vitest'
import {
    centsToText,
    isWellFormedMoney,
    MAX_LINE_AMOUNT,
    MAX_TOTAL,
    parseMoney,
    roundHalfAwayFromZero,
} from './money'

describe('money limits', () => {
    it('stores totals up to 2^53-1', () => {
        expect(MAX_TOTAL).toBe(2 ** 53 - 1)
    })

    it('has a line limit below the total limit', () => {
        expect(MAX_LINE_AMOUNT).toBe(10 ** 15)
        expect(MAX_LINE_AMOUNT).toBeLessThan(MAX_TOTAL)
    })

    it('accepts the largest storable amount and rejects one cent more', () => {
        expect(parseMoney('90071992547409.91')).toBe(9007199254740991)
        expect(parseMoney('-90071992547409.91')).toBe(-9007199254740991)
        expect(parseMoney('90071992547409.92')).toBeNull()
        expect(parseMoney('-90071992547409.92')).toBeNull()
        expect(parseMoney('999999999999999.99')).toBeNull()
    })

    it('tells a too large amount from malformed text', () => {
        expect(isWellFormedMoney('90071992547409.92')).toBe(true)
        expect(isWellFormedMoney('abc')).toBe(false)
        expect(isWellFormedMoney(' 5 ')).toBe(true)
    })

    it('writes the largest amounts so that they parse back', () => {
        expect(centsToText(MAX_TOTAL)).toBe('90,071,992,547,409.91')
        expect(parseMoney(centsToText(MAX_TOTAL))).toBe(MAX_TOTAL)
        expect(parseMoney(centsToText(-MAX_TOTAL))).toBe(-MAX_TOTAL)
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
        ['$5', 500],
        ['-$5', -500],
        ['\u20ac5', 500],
        ['-\u20ac5', -500],
        ['\u00a35', 500],
        ['CA$5', 500],
        ['USD$5', 500],
        ['CHF\u00a05', 500],
        ['5 EUR', 500],
    ])('parses %j', (text, cents) => expect(parseMoney(text)).toBe(cents))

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
    ])('rejects %j', text => expect(parseMoney(text)).toBeNull())

    it('parses -0 as positive zero', () => {
        expect(Object.is(parseMoney('-0'), 0)).toBe(true)
    })
})

describe('roundHalfAwayFromZero', () => {
    it('rounds half away from zero, with float noise rounded away', () => {
        expect(roundHalfAwayFromZero(2.5)).toBe(3)
        expect(roundHalfAwayFromZero(-2.5)).toBe(-3)
        expect(roundHalfAwayFromZero(10.005 * 100)).toBe(1001)
    })
})
