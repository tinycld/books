// Money is a whole number of minor units. Server code uses this file too, and the server has no `Intl`.

/** The largest total. A number holds every whole value only up to 2^53 − 1. */
export const MAX_TOTAL = Number.MAX_SAFE_INTEGER

/** The largest amount of one line. It is below MAX_TOTAL, so one line always fits. */
export const MAX_LINE_AMOUNT = 1_000_000_000_000_000

// A currency symbol or code is optional. Commas are only thousands groups, and the first group cannot start with zero.
const anySpace = '[ \\u00a0\\u202f]'
const prefix = `(?:(?:[A-Z]{1,3}\\$|[$€£¥₹₩₽₺฿₫₪₱])|[A-Z]{3}${anySpace}+)?`
const number = '([1-9]\\d{0,2}(?:,\\d{3})+|\\d+)(?:\\.(\\d{1,2}))?'
const typedMoney = new RegExp(`^(-?)${prefix}${number}(?:${anySpace}+[A-Z]{3})?$`)

/** Tells malformed text from a correct amount above MAX_TOTAL. */
export function isWellFormedMoney(typed: string): boolean {
    return typedMoney.test(typed.trim())
}

/** The minor units of a typed amount, or null when the text is not an amount or is above MAX_TOTAL. */
export function parseMoney(typed: string): number | null {
    const match = typedMoney.exec(typed.trim())
    if (!match) return null
    const [, sign, whole = '', fraction = ''] = match
    // Integer math on the digits keeps the limit check exact: a float loses cents near 2^53
    const amount = BigInt(whole.replace(/,/g, '') + fraction.padEnd(2, '0'))
    if (amount > BigInt(MAX_TOTAL)) return null
    return sign === '-' && amount !== 0n ? -Number(amount) : Number(amount)
}

/** The amount with thousands groups and two decimals, and no currency. `parseMoney` reads it back. */
export function centsToText(cents: number): string {
    const digits = BigInt(Math.abs(cents)).toString().padStart(3, '0')
    const whole = digits.slice(0, -2).replace(/\B(?=(\d{3})+$)/g, ',')
    return `${cents < 0 ? '-' : ''}${whole}.${digits.slice(-2)}`
}

// The epsilon rounds 1000.4999999999999 (10.005 * 100) as a person who reads the decimal expects
export function roundHalfAwayFromZero(value: number): number {
    return Math.sign(value) * Math.round(Math.abs(value) * (1 + Number.EPSILON))
}
