// Money is a whole number of minor units. Server code uses this file too, and the server has no `Intl`.

/** The largest total. A number holds every whole value only up to 2^53 − 1. */
export const MAX_TOTAL = Number.MAX_SAFE_INTEGER

/** The largest amount of one line. It is below MAX_TOTAL, so one line always fits. */
export const MAX_LINE_AMOUNT = 1_000_000_000_000_000

// Commas are only thousands groups, and the first group cannot start with zero
const plainNumber = /^([1-9]\d{0,2}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?$/
const space = /^[ \u00a0\u202f]$/

// A mark that ends with a letter needs a space before the number: "CHF 5", but "$5"
function afterMarkBefore(text: string, mark: string) {
    if (!text.startsWith(mark)) return ''
    const rest = text.slice(mark.length)
    if (!/[A-Za-z]$/.test(mark)) return rest
    return space.test(rest.charAt(0)) ? rest.slice(1) : ''
}

function beforeMarkAfter(text: string, mark: string) {
    if (!text.endsWith(mark)) return ''
    const rest = text.slice(0, -mark.length)
    return space.test(rest.slice(-1)) ? rest.slice(0, -1) : ''
}

/** The sign and the digits of a typed amount, with at most one of the `marks` of the currency. */
function readMoney(typed: string, marks: readonly string[]) {
    const text = typed.trim()
    const inParentheses = text.startsWith('(') && text.endsWith(')')
    const hasMinus = text.startsWith('-')
    const unsigned = inParentheses ? text.slice(1, -1) : text.slice(hasMinus ? 1 : 0)
    const candidates = [
        unsigned,
        ...marks.flatMap(mark => [
            afterMarkBefore(unsigned, mark),
            beforeMarkAfter(unsigned, mark),
        ]),
    ]
    for (const candidate of candidates) {
        const match = plainNumber.exec(candidate)
        if (!match) continue
        const [, whole = '', fraction = ''] = match
        return {
            isNegative: inParentheses || hasMinus,
            digits: whole.replace(/,/g, '') + fraction.padEnd(2, '0'),
        }
    }
    return null
}

/** Tells malformed text from a correct amount above MAX_TOTAL. */
export function isWellFormedMoney(typed: string, marks: readonly string[]): boolean {
    return readMoney(typed, marks) !== null
}

/**
 * The minor units of a typed amount, or null when the text is not an amount or is above MAX_TOTAL.
 * `marks` is each text that is permitted for the currency of the book: its code and its symbols.
 */
export function parseMoney(typed: string, marks: readonly string[]): number | null {
    const read = readMoney(typed, marks)
    if (!read) return null
    // Integer math on the digits keeps the limit check exact: a float loses cents near 2^53
    const amount = BigInt(read.digits)
    if (amount > BigInt(MAX_TOTAL)) return null
    return read.isNegative && amount !== 0n ? -Number(amount) : Number(amount)
}

/**
 * The amount for a refusal of the server: two decimals, no groups and no currency. Also a text of digits, for a sum
 * above what a number holds.
 */
export function formatMinor(amount: number | bigint | string): string {
    const value = BigInt(amount)
    const digits = (value < 0n ? -value : value).toString().padStart(3, '0')
    return `${value < 0n ? '-' : ''}${digits.slice(0, -2)}.${digits.slice(-2)}`
}

/** The amount with thousands groups and two decimals, and no currency. `parseMoney` reads it back. */
export function centsToText(cents: number): string {
    const digits = BigInt(Math.abs(cents)).toString().padStart(3, '0')
    const whole = digits.slice(0, -2).replace(/\B(?=(\d{3})+$)/g, ',')
    return `${cents < 0 ? '-' : ''}${whole}.${digits.slice(-2)}`
}

// The noise of a float product that is permitted below one half. It has a limit: near 2^53 the
// relative noise alone is more than one half.
const MAX_ROUNDING_NOISE = 0.001

// The noise rounds 1000.4999999999999 (10.005 * 100) as a person who reads the decimal expects.
// The subtraction of the whole part is exact, so a whole number does not change.
export function roundHalfAwayFromZero(value: number): number {
    const size = Math.abs(value)
    const whole = Math.floor(size)
    const noise = Math.min(size * Number.EPSILON, MAX_ROUNDING_NOISE)
    const up = size - whole >= 0.5 - noise ? 1 : 0
    return Math.sign(value) * (whole + up)
}
