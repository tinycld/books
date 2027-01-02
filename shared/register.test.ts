import { describe, expect, test } from 'vitest'
import {
    amountOfText,
    entryNumberLabel,
    entryTypeLabel,
    fiscalStartMonth,
    formatDay,
    localDay,
    RANGE_PRESETS,
    rangeForPreset,
    registerBalances,
    registerViewState,
} from './register'

describe('rangeForPreset', () => {
    test.each([
        ['this-month', 1, '2027-01-14', { from: '2027-01-01', to: '2027-01-14' }],
        ['last-month', 1, '2027-01-14', { from: '2026-12-01', to: '2026-12-31' }],
        ['last-month', 1, '2028-03-01', { from: '2028-02-01', to: '2028-02-29' }],
        ['this-quarter', 1, '2027-05-14', { from: '2027-04-01', to: '2027-05-14' }],
        ['this-quarter', 2, '2027-01-14', { from: '2026-11-01', to: '2027-01-14' }],
        ['this-fiscal-year', 7, '2027-01-14', { from: '2026-07-01', to: '2027-01-14' }],
        ['last-fiscal-year', 7, '2027-01-14', { from: '2025-07-01', to: '2026-06-30' }],
    ] as const)('%s with a year from month %i on %s', (preset, month, today, range) => {
        expect(rangeForPreset(preset, today, month)).toEqual(range)
    })

    test('has the five presets, and this month is first', () => {
        expect(RANGE_PRESETS.map(each => each.label)).toEqual([
            'This month',
            'Last month',
            'This quarter',
            'This fiscal year',
            'Last fiscal year',
        ])
    })

    test('the fiscal year starts in January with no settings', () => {
        expect(fiscalStartMonth(undefined)).toBe(1)
        expect(fiscalStartMonth({ fiscal_year_start_month: 4 })).toBe(4)
        expect(fiscalStartMonth({ fiscal_year_start_month: 0 })).toBe(1)
    })
})

const line = (id: string, debit: number, credit: number) => ({ id, debit, credit })

describe('registerBalances', () => {
    // The oldest line first
    const rows = [line('a', 100, 0), line('b', 0, 30), line('c', 5, 0)]
    const sums = { opening: '1000', ending: '1075' }

    test('the oldest first: each balance follows the opening balance', () => {
        const balances = registerBalances('bank', rows.slice(0, 2), 'oldest', sums)
        expect([...balances]).toEqual([
            ['a', 1_100],
            ['b', 1_070],
        ])
    })

    // A part of the range, which is not all of it: the balances come down from the ending balance
    test('the newest first: each balance comes down from the ending balance', () => {
        const balances = registerBalances('bank', [...rows].reverse().slice(0, 2), 'newest', sums)
        expect([...balances]).toEqual([
            ['c', 1_075],
            ['b', 1_070],
        ])
    })

    test.each([
        ['bank', 10],
        ['accounts_receivable', 10],
        ['other_current_asset', 10],
        ['fixed_asset', 10],
        ['other_asset', 10],
        ['expense', 10],
        ['other_expense', 10],
        ['cost_of_goods_sold', 10],
        ['accounts_payable', -10],
        ['credit_card', -10],
        ['other_current_liability', -10],
        ['long_term_liability', -10],
        ['equity', -10],
        ['income', -10],
        ['other_income', -10],
    ])('a debit of 10 on %s gives %i', (type, balance) => {
        const balances = registerBalances(type, [line('a', 10, 0)], 'oldest', {
            opening: '0',
            ending: '10',
        })
        expect(balances.get('a')).toBe(balance)
    })

    test('a balance that a number cannot hold to the cent is null, and so is each one after it', () => {
        const balances = registerBalances('bank', [line('a', 10, 0), line('b', 0, 20)], 'oldest', {
            opening: String(Number.MAX_SAFE_INTEGER - 5),
            ending: '0',
        })
        expect([balances.get('a'), balances.get('b')]).toEqual([null, null])
    })

    test('a sum of the server is null when a number cannot hold it', () => {
        expect(amountOfText('bank', '-250')).toBe(-250)
        expect(amountOfText('income', '-250')).toBe(250)
        expect(amountOfText('bank', '9007199254740993')).toBeNull()
    })
})

describe('registerViewState', () => {
    const ready = {
        isError: false,
        isReady: true,
        hasAccount: true,
        hasRows: true,
        hasAnyActivity: true,
    }
    test.each([
        [{ isReady: false }, 'loading'],
        [{ isError: true, isReady: false, hasAccount: false }, 'error'],
        [{ hasAccount: false }, 'not-found'],
        [{ hasRows: false, hasAnyActivity: false }, 'empty'],
        [{ hasRows: false }, 'empty-range'],
        [{ hasAnyActivity: false }, 'ready'],
    ] as const)('%o is %s', (change, state) => {
        expect(registerViewState({ ...ready, ...change })).toBe(state)
    })
})

test('a day as text, and the day of the device', () => {
    expect(formatDay('2027-01-05')).toBe('Jan 5, 2027')
    expect(localDay(new Date(2027, 0, 5, 23, 59))).toBe('2027-01-05')
    expect(entryNumberLabel('')).toBe('—')
    expect(entryNumberLabel('JE-4')).toBe('JE-4')
})

describe('entryTypeLabel', () => {
    test.each([
        ['manual', 'journal', '', 'Journal entry'],
        ['manual', 'transfer', '', 'Transfer'],
        ['document', 'invoice', '', 'Invoice'],
        ['opening_balance', 'journal', '', 'Opening balances'],
        ['reversal', 'journal', '12', 'Reversal of 12'],
        ['void_reversal', 'transfer', 'TR-3', 'Void reversal of TR-3'],
        ['auto_reversal', 'journal', '', 'Auto reversal'],
        ['unknown', 'unknown', '', 'Journal entry'],
    ])('%s of a %s', (origin, docType, reverses, label) => {
        expect(entryTypeLabel(origin, docType, reverses)).toBe(label)
    })
})
