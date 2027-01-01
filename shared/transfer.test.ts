import { describe, expect, test } from 'vitest'
import { ACCOUNT_TYPES } from './account-types'
import { isTransferAccount, TRANSFER_ACCOUNT_TYPES } from './transfer'

const keys = ACCOUNT_TYPES.map(type => type.key)

describe('the account types of a transfer', () => {
    test('are the types of the balance sheet with no receivable and no payable', () => {
        expect([...TRANSFER_ACCOUNT_TYPES]).toEqual([
            'bank',
            'other_current_asset',
            'fixed_asset',
            'other_asset',
            'credit_card',
            'other_current_liability',
            'long_term_liability',
            'equity',
        ])
        expect(TRANSFER_ACCOUNT_TYPES.filter(key => !keys.includes(key))).toEqual([])
    })

    test('decide which accounts a transfer may use', () => {
        const allowed = keys.filter(type => isTransferAccount({ type }))
        expect(allowed.sort()).toEqual([...TRANSFER_ACCOUNT_TYPES].sort())
    })
})
