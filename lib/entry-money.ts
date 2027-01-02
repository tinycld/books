// The amounts of the entry forms, as the currency of the book writes them
import { formatMoney } from '@tinycld/core/shared/lib/money'
import { parseMoney } from '../shared/money'

// The code of the currency and its symbols: each may stand before or after a typed number. The symbol is what stays of
// zero without its digits: Hermes has no `formatToParts`
function currencyMarks(currency: string) {
    const symbols = (['symbol', 'narrowSymbol'] as const).flatMap(currencyDisplay => {
        try {
            const options = { style: 'currency', currency, currencyDisplay } as const
            const zero = new Intl.NumberFormat('en-US', options).format(0)
            const mark = zero.replace(/[\d.,\s]/g, '')
            return mark === '' ? [] : [mark]
        } catch {
            // No currency code: the code itself is the one mark
            return []
        }
    })
    return [...new Set([currency, ...symbols])]
}

export function moneyOf(currency: string) {
    const marks = currencyMarks(currency)
    const parse = (text: string) => parseMoney(text, marks)
    /** A side with no amount shows nothing */
    const text = (cents: number) => (cents === 0 ? '' : formatMoney(cents, currency))
    return {
        parse,
        text,
        /** A text that is no amount stays as typed */
        tidy: (typed: string) => {
            const cents = typed.trim() === '' ? 0 : parse(typed)
            return cents === null ? typed : text(cents)
        },
        show: (cents: number) => formatMoney(cents, currency),
    }
}

export type EntryMoney = ReturnType<typeof moneyOf>
