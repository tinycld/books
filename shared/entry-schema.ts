// The rules of a journal entry: the form checks the typed text with them, and the server checks the amount of a line

import { z } from 'zod'
import { isDay } from './days'
import { amountOf, dropBlankLines, isBlankLine, type ParseAmount, sumLines } from './entry-lines'
import { ENTRY_MEMO_MAX, LINE_MEMO_MAX, MAX_ENTRY_LINES } from './field-limits'
import { tooManyLinesMessage } from './messages'
import { MAX_LINE_AMOUNT } from './money'

/** The amount of one side of a line, in minor units. */
export const entryAmount = z.number().int().min(0).max(MAX_LINE_AMOUNT)

const atMost = (most: number, message: string) =>
    z.string().refine(text => [...text].length <= most, message)

const DAY_MESSAGE = 'Enter a date as YYYY-MM-DD'
const NOT_BALANCED = 'Debits and credits must be equal before this entry can be posted.'

// What is wrong with a text that is no amount, for the faults that a person makes most
function amountFault(text: string) {
    if (/\d\.$/.test(text)) return 'Add the digits after the point, or remove the point'
    if (/^-?\./.test(text)) return 'Add a digit before the point: 0.50'
    if (/,\d{1,2}$/.test(text)) return 'Use a point for the decimals: 1,234.50'
    if (/\.\d{3,}$/.test(text)) return 'Too many digits after the point'
    return 'Enter an amount like 1,234.50'
}

function lineSchema(parse: ParseAmount) {
    return z
        .object({
            id: z.string(),
            account: z.string(),
            debit: z.string(),
            credit: z.string(),
            memo: atMost(LINE_MEMO_MAX, `A line memo can have at most ${LINE_MEMO_MAX} characters`),
        })
        .superRefine((line, ctx) => {
            if (isBlankLine(line)) return
            const refuse = (field: string, message: string) =>
                ctx.addIssue({ code: 'custom', path: [field], message })
            if (line.account === '') refuse('account', 'Choose an account')
            const sides = (['debit', 'credit'] as const).map(side => {
                const amount = amountOf(line[side], parse)
                if (amount === null) refuse(side, amountFault(line[side].trim()))
                else if (amount < 0) refuse(side, 'Amounts cannot be negative')
                else if (!entryAmount.safeParse(amount).success) {
                    refuse(side, 'The amount is too large')
                }
                return amount ?? 0
            })
            if (sides.every(amount => amount !== 0)) {
                refuse('credit', 'Use a debit or a credit on a line, not both')
            }
        })
}

/** `post` also asks for what only a post needs. A blank line is not saved and counts nowhere. */
export function entryFormSchema(parse: ParseAmount, mode: 'draft' | 'post') {
    return z
        .object({
            date: z.string().refine(isDay, DAY_MESSAGE),
            memo: atMost(ENTRY_MEMO_MAX, `A memo can have at most ${ENTRY_MEMO_MAX} characters`),
            autoReverseOn: z.string(),
            lines: z.array(lineSchema(parse)),
        })
        .superRefine((values, ctx) => {
            const refuse = (field: string, message: string) =>
                ctx.addIssue({ code: 'custom', path: [field], message })
            const typed = dropBlankLines(values.lines)
            if (typed.length > MAX_ENTRY_LINES) {
                refuse('lines', tooManyLinesMessage(MAX_ENTRY_LINES))
            }
            if (values.autoReverseOn !== '') {
                if (!isDay(values.autoReverseOn)) refuse('autoReverseOn', DAY_MESSAGE)
                else if (isDay(values.date) && values.autoReverseOn <= values.date) {
                    refuse('autoReverseOn', 'The auto-reverse date must be after the entry date')
                }
            }
            const totals = sumLines(typed, parse)
            if (totals.isTooLarge) refuse('lines', 'The total is too large')
            if (mode === 'draft' || totals.hasInvalid || totals.isTooLarge) return
            const withAmount = typed.filter(line =>
                [line.debit, line.credit].some(text => (amountOf(text, parse) ?? 0) !== 0)
            )
            if (withAmount.length < 2) refuse('lines', 'Enter an amount on at least two lines')
            if (!totals.isBalanced) refuse('lines', NOT_BALANCED)
        })
}

export type EntryFormValues = z.infer<ReturnType<typeof entryFormSchema>>

/** A reversal is dated on or after the entry that it reverses */
export function reverseSchema(entryDate: string) {
    return z.object({
        date: z
            .string()
            .refine(isDay, DAY_MESSAGE)
            .refine(
                date => !isDay(date) || date >= entryDate,
                'The reversal cannot be dated before the entry'
            ),
        memo: atMost(ENTRY_MEMO_MAX, `The memo is longer than ${ENTRY_MEMO_MAX} characters`),
    })
}

/** The first day of the month after the entry, or today when that is later */
export function defaultReverseDate(entryDate: string, today: string): string {
    const [year = 0, month = 0] = entryDate.split('-').map(Number)
    const next = new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10)
    return today > next ? today : next
}
