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

    // Only an account of an expense type takes a 1099 box
    it('have these expense types, and bank and income are not among them', () => {
        const expense = ACCOUNT_TYPES.filter(type => type.group === 'expense')
        expect(expense.map(type => type.key).sort()).toEqual([
            'cost_of_goods_sold',
            'expense',
            'other_expense',
        ])
        for (const key of ['bank', 'income', 'other_income']) {
            expect(accountTypeDef(key)?.group, key).not.toBe('expense')
        }
        expect(accountTypeDef('')).toBeUndefined()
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
