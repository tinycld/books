import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

// Hermes on iOS has no Intl.NumberFormat.prototype.formatToParts (Sentry
// TINYCLD-4Z: the Books dashboard threw in formatMoney). Each helper runs once with
// the full Intl of Node and once without formatToParts, and must give the same
// result both times.

const NBSP = ' '

const MONEY: [number, string, string][] = [
    [0, 'USD', '$0.00'],
    [-0.4, 'USD', '$0.00'],
    [-5, 'USD', '-$0.05'],
    [123456, 'USD', '$1,234.56'],
    [-123456, 'USD', '-$1,234.56'],
    [9007199254740991, 'USD', '$90,071,992,547,409.91'],
    [-9007199254740991, 'USD', '-$90,071,992,547,409.91'],
    [123456, 'EUR', '€1,234.56'],
    [-123456, 'CHF', `-CHF${NBSP}1,234.56`],
    [123456, 'JPY', '¥1,234.56'],
    [123456, '', '1,234.56'],
    [123456, 'xx1', '1,234.56 xx1'],
]

const PARSED: [string, string, number | null][] = [
    ['$1,234.56', 'USD', 123456],
    ['-$1,234.56', 'USD', -123456],
    ['1234.5', 'USD', 123450],
    ['€1,234.56', 'EUR', 123456],
    [`CHF${NBSP}1,234.56`, 'CHF', 123456],
    ['CHF 1,234.56', 'CHF', 123456],
    ['€1,234.56', 'USD', null],
    ['$90,071,992,547,409.91', 'USD', 9007199254740991],
    ['1,234.56', 'xx1', 123456],
]

const numberParts = Intl.NumberFormat.prototype.formatToParts
const dateParts = Intl.DateTimeFormat.prototype.formatToParts

function removeFormatToParts() {
    Reflect.deleteProperty(Intl.NumberFormat.prototype, 'formatToParts')
    Reflect.deleteProperty(Intl.DateTimeFormat.prototype, 'formatToParts')
}

function restoreFormatToParts() {
    Intl.NumberFormat.prototype.formatToParts = numberParts
    Intl.DateTimeFormat.prototype.formatToParts = dateParts
}

// Fresh modules each time: money-text.ts caches a pattern per currency, so a run
// must not see what the other run cached.
async function freshMoney() {
    vi.resetModules()
    return import('../tinycld/books/lib/money')
}

describe.each([
    { engine: 'with formatToParts', setUp: () => {}, tearDown: () => {} },
    { engine: 'without formatToParts', setUp: removeFormatToParts, tearDown: restoreFormatToParts },
])('$engine', ({ setUp, tearDown }) => {
    let money: Awaited<ReturnType<typeof freshMoney>>

    beforeAll(async () => {
        setUp()
        money = await freshMoney()
    })

    afterAll(tearDown)

    it.each(MONEY)('formatMoney(%s, %j) is %j', (cents, currency, text) => {
        expect(money.formatMoney(cents, currency)).toBe(text)
    })

    it.each(PARSED)('parseMoney(%j, %j) is %j', (text, currency, cents) => {
        expect(money.parseMoney(text, currency)).toBe(cents)
    })

    // Text with an unknown code appended ("1,234.56 xx1") is not that code's form.
    const knownCurrency = MONEY.filter(([, currency]) => currency !== 'xx1')

    it.each(knownCurrency)('formatMoney(%s, %j) parses back in its currency', (cents, currency) => {
        const expected = Math.abs(cents) < 0.5 ? 0 : cents
        expect(money.parseMoney(money.formatMoney(cents, currency), currency)).toBe(expected)
    })
})
