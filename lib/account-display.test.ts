import { describe, expect, test } from 'vitest'
import { accountDisplay, balanceText, balanceTone, isAccountGone } from './account-display'

describe('isAccountGone', () => {
    test('is true only for an account that a loaded list lacks', () => {
        expect(isAccountGone({ isLoaded: true, account: undefined })).toBe(true)
        expect(isAccountGone({ isLoaded: true, account: {} })).toBe(false)
    })

    test('is false while the list loads or did not load', () => {
        expect(isAccountGone({ isLoaded: false, account: undefined })).toBe(false)
    })
})

describe('accountDisplay', () => {
    test('gives the labels and the group', () => {
        expect(accountDisplay('bank', 'checking')).toEqual({
            typeLabel: 'Bank',
            detailLabel: 'Checking',
            group: 'asset',
        })
    })

    test('shows the key of a type or a detail type that it does not know', () => {
        expect(accountDisplay('odd', 'thing')).toEqual({
            typeLabel: 'odd',
            detailLabel: 'thing',
            group: null,
        })
    })
})

describe('a balance', () => {
    test('is money, with the sign', () => {
        expect(balanceText(123456, 'USD')).toBe('$1,234.56')
        expect(balanceText(-500, 'USD')).toBe('-$5.00')
        expect(balanceTone(-500)).toBe('text-foreground')
    })

    test('that is not exact says so, as a danger', () => {
        expect(balanceText(null, 'USD')).toBe('Too large')
        expect(balanceTone(null)).toBe('text-danger')
    })
})
