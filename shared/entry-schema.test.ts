import { describe, expect, it } from 'vitest'
import type { EntryFormLine } from './entry-lines'
import {
    defaultReverseDate,
    type EntryFormValues,
    entryAmount,
    entryFormSchema,
    fieldErrors,
    reverseSchema,
} from './entry-schema'

const parse = (text: string) => (/^-?\d+$/.test(text) ? Number(text) : null)

const line = (values: Partial<EntryFormLine>): EntryFormLine => ({
    id: 'x',
    account: 'a',
    debit: '',
    credit: '',
    memo: '',
    ...values,
})

const values = (changed: Partial<EntryFormValues> = {}): EntryFormValues => ({
    date: '2026-05-01',
    memo: '',
    autoReverseOn: '',
    lines: [line({ debit: '5' }), line({ credit: '5' })],
    ...changed,
})

function issues(mode: 'draft' | 'post', input: EntryFormValues) {
    const result = entryFormSchema(parse, mode).safeParse(input)
    return result.success
        ? []
        : result.error.issues.map(issue => `${issue.path.join('.')}: ${issue.message}`)
}

describe('the schema of the form', () => {
    it('takes a balanced entry to post', () => {
        expect(issues('post', values())).toEqual([])
    })

    it('takes a draft that does not balance, and refuses its post', () => {
        const open = values({ lines: [line({ debit: '5' }), line({ credit: '3' })] })
        expect(issues('draft', open)).toEqual([])
        expect(issues('post', open)).toEqual([
            'lines: Debits and credits must be equal before this entry can be posted.',
        ])
    })

    it('needs two lines with an amount to post', () => {
        expect(issues('post', values({ lines: [line({ account: 'a' })] }))).toContain(
            'lines: Enter an amount on at least two lines'
        )
    })

    it('needs an account on a line that has a value, and none on a blank line', () => {
        const blank = line({ account: '' })
        expect(issues('draft', values({ lines: [blank] }))).toEqual([])
        expect(issues('draft', values({ lines: [line({ account: '', memo: 'm' })] }))).toEqual([
            'lines.0.account: Choose an account',
        ])
    })

    it('refuses a bad amount, a negative amount and two sides', () => {
        expect(issues('draft', values({ lines: [line({ debit: 'x' })] }))).toEqual([
            'lines.0.debit: Enter an amount like 1,234.50',
        ])
        expect(issues('draft', values({ lines: [line({ credit: '-1' })] }))).toEqual([
            'lines.0.credit: Amounts cannot be negative',
        ])
        expect(issues('draft', values({ lines: [line({ debit: '1', credit: '1' })] }))).toEqual([
            'lines.0.credit: Use a debit or a credit on a line, not both',
        ])
    })

    it.each([
        ['12.', 'Add the digits after the point, or remove the point'],
        ['.5', 'Add a digit before the point: 0.50'],
        ['1,23', 'Use a point for the decimals: 1,234.50'],
        ['1.234,56', 'Use a point for the decimals: 1,234.50'],
        ['1.005', 'Too many digits after the point'],
        ['abc', 'Enter an amount like 1,234.50'],
    ])('says what is wrong with the amount %s', (debit, message) => {
        expect(issues('draft', values({ lines: [line({ debit })] }))).toEqual([
            `lines.0.debit: ${message}`,
        ])
    })

    it('refuses bad days', () => {
        expect(issues('draft', values({ date: '2026-02-30' }))).toEqual([
            'date: Enter a date as YYYY-MM-DD',
        ])
        expect(issues('draft', values({ autoReverseOn: '2026-05-01' }))).toEqual([
            'autoReverseOn: The auto-reverse date must be after the entry date',
        ])
    })

    it('refuses line 1,001 and not 1,000 lines with a blank one', () => {
        const many = (count: number) => Array.from({ length: count }, () => line({ memo: 'm' }))
        expect(issues('draft', values({ lines: many(1001) }))).toEqual([
            'lines: A journal entry can have at most 1000 lines.',
        ])
        const withBlank = [...many(1000), line({ account: '' })]
        expect(issues('draft', values({ lines: withBlank }))).toEqual([])
    })

    it('has the limits of the memos', () => {
        expect(issues('draft', values({ memo: 'x'.repeat(4001) }))).toEqual([
            'memo: A memo can have at most 4000 characters',
        ])
        expect(issues('draft', values({ lines: [line({ memo: 'x'.repeat(1001) })] }))).toEqual([
            'lines.0.memo: A line memo can have at most 1000 characters',
        ])
    })

    it('has one amount rule for the server', () => {
        expect(entryAmount.safeParse(0).success).toBe(true)
        expect(entryAmount.safeParse(1.5).success).toBe(false)
        expect(entryAmount.safeParse(-1).success).toBe(false)
        expect(entryAmount.safeParse(1_000_000_000_000_001).success).toBe(false)
    })
})

describe('the check of one typed field', () => {
    const wrong = values({
        date: 'soon',
        lines: [line({ account: '', debit: '5.' }), line({ credit: 'x' })],
    })

    it('says only what is wrong with the line of that field', () => {
        expect(fieldErrors(parse, wrong, ['lines.1.credit'])).toEqual({
            lines: { 1: { credit: { type: 'custom', message: expect.any(String) } } },
        })
    })

    it('says only what is wrong with that header field', () => {
        expect(Object.keys(fieldErrors(parse, wrong, ['date']) ?? {})).toEqual(['date'])
        expect(fieldErrors(parse, wrong, ['memo'])).toEqual({})
    })

    it('leaves a check of more to the whole schema', () => {
        expect(fieldErrors(parse, wrong, ['date', 'memo'])).toBeNull()
        expect(fieldErrors(parse, wrong, ['lines'])).toBeNull()
        expect(fieldErrors(parse, wrong, undefined)).toBeNull()
    })
})

describe('a reversal', () => {
    const schema = reverseSchema('2030-05-10')
    const problemOf = (date: string) =>
        schema.safeParse({ date, memo: '' }).error?.issues[0]?.message

    it('takes a day on or after the day of the entry', () => {
        expect(problemOf('2030-05-10')).toBeUndefined()
        expect(problemOf('2030-06-01')).toBeUndefined()
    })

    it('refuses an earlier day and a text that is no day', () => {
        expect(problemOf('2030-05-09')).toBe('The reversal cannot be dated before the entry')
        expect(problemOf('soon')).toBe('Enter a date as YYYY-MM-DD')
    })

    it('starts on the first day of the next month, and never before today', () => {
        expect(defaultReverseDate('2030-05-10', '2030-05-11')).toBe('2030-06-01')
        expect(defaultReverseDate('2030-12-31', '2030-12-31')).toBe('2031-01-01')
        expect(defaultReverseDate('2030-05-10', '2030-08-02')).toBe('2030-08-02')
    })
})
