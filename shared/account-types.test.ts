import { describe, expect, it } from 'vitest'
import { ACCOUNT_TYPES, accountTypeDef, hasDetailType } from './account-types'

const NORMAL_SIDE = {
    asset: 'debit',
    expense: 'debit',
    liability: 'credit',
    equity: 'credit',
    income: 'credit',
}

describe('account types', () => {
    it.each(ACCOUNT_TYPES)('$key has the normal side of its group and a detail type', type => {
        expect(type.normal).toBe(NORMAL_SIDE[type.group])
        expect(type.detailTypes.length).toBeGreaterThan(0)
    })

    it('have keys that are used one time', () => {
        const keys = ACCOUNT_TYPES.map(type => type.key)
        expect(new Set(keys).size).toBe(keys.length)
        expect(keys).toHaveLength(15)
    })

    it('list "Bad debts" among the Expense detail types', () => {
        expect(accountTypeDef('expense')?.detailTypes).toContainEqual({
            key: 'bad_debts',
            label: 'Bad debts',
        })
    })

    it('look a type up by key', () => {
        expect(accountTypeDef('bank')?.label).toBe('Bank')
        expect(accountTypeDef('nope')).toBeUndefined()
    })

    it('know which detail types a type has', () => {
        expect(hasDetailType('bank', 'checking')).toBe(true)
        expect(hasDetailType('bank', 'rent_lease')).toBe(false)
        expect(hasDetailType('nope', 'checking')).toBe(false)
    })
})
