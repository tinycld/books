// Sales tax: rates in parts per million (1% is 10,000 ppm) and amounts in cents. Each step is integer arithmetic, so
// that a total of the server and of a form are the same cents

export const PPM_PER_PERCENT = 10_000
export const MAX_RATE_PPM = 1_000_000

const PPM_WHOLE = 1_000_000
const PPM_DECIMALS = 4
// Digits, then at most 4 decimals and a percent sign: no sign, no exponent, no other text
const RATE_TEXT = /^(\d{1,3})(?:\.(\d{1,4}))?(?:\s*%)?$/

/** The rate of a text such as "8.875" or "8.25 %", in ppm, or null for a text that is no rate from 0% to 100%. */
export function parseRate(text: string): number | null {
    const found = RATE_TEXT.exec(text.trim())
    if (!found) return null
    const decimals = (found[2] ?? '').padEnd(PPM_DECIMALS, '0')
    const ppm = Number(found[1]) * PPM_PER_PERCENT + Number(decimals)
    return ppm > MAX_RATE_PPM ? null : ppm
}

/** The percent of a rate, such as "8.875%". */
export function ratePercentText(ppm: number): string {
    if (!Number.isSafeInteger(ppm)) throw new RangeError('The rate is not a whole number of ppm.')
    const size = Math.abs(ppm)
    const rest = size % PPM_PER_PERCENT
    const whole = `${ppm < 0 ? '-' : ''}${(size - rest) / PPM_PER_PERCENT}`
    const decimals = String(rest).padStart(PPM_DECIMALS, '0').replace(/0+$/, '')
    return decimals ? `${whole}.${decimals}%` : `${whole}%`
}

/** The rate of a group, for its label. The tax of a group is the sum of the tax of each rate. */
export const groupPpm = (ppms: readonly number[]) => ppms.reduce((sum, ppm) => sum + ppm, 0)

export interface TaxPart {
    rate: string
    ppm: number
}

export interface Tax {
    total: number
    parts: { rate: string; cents: number }[]
}

// `cents * ppm` can be past the exact integers, so the millions of the amount and its rest are each multiplied alone
function taxOfOne(cents: number, ppm: number) {
    const amount = Math.abs(cents)
    const rest = amount % PPM_WHOLE
    const millions = (amount - rest) / PPM_WHOLE
    const part = rest * ppm
    const below = part % PPM_WHOLE
    const tax = millions * ppm + (part - below) / PPM_WHOLE + (2 * below >= PPM_WHOLE ? 1 : 0)
    // Half away from zero. No -0
    return cents < 0 && tax !== 0 ? -tax : tax
}

/** The tax on an amount: each rate is rounded to a cent alone, and the total is their sum. */
export function taxOf(parts: readonly TaxPart[], cents: number): Tax {
    if (!Number.isSafeInteger(cents))
        throw new RangeError('The amount is not a whole number of cents.')
    let total = 0
    const taxes = parts.map(({ rate, ppm }) => {
        if (!Number.isInteger(ppm) || ppm < 0 || ppm > MAX_RATE_PPM) {
            throw new RangeError('The rate is not from 0 to 1,000,000 ppm.')
        }
        const tax = taxOfOne(cents, ppm)
        total += tax
        if (!Number.isSafeInteger(total)) throw new RangeError('The tax is too large.')
        return { rate, cents: tax }
    })
    return { total, parts: taxes }
}
