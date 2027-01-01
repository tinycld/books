import { describe, expect, test } from 'vitest'
import {
    type DefaultAccount,
    defaultAssetAccount,
    defaultExpenseAccount,
    defaultIncomeAccount,
    newProductValues,
} from './product-defaults'
import { EMPTY_PRODUCT_FIELDS } from './product-schema'

const idOf = (number: string) => `acc-${number}`

function account(
    number: string,
    name: string,
    type: string,
    detail_type: string,
    inactive = false
): DefaultAccount {
    return { id: idOf(number), name, number, type, detail_type, parent: null, inactive }
}

const CHECKING = account('1000', 'Checking', 'bank', 'checking')
const CONSULTING = account('4000', 'Consulting Income', 'income', 'service_income')
const RETAINERS = account('4050', 'Retainers', 'income', 'service_income', true)
const PRODUCT_SALES = account('4100', 'Product Sales', 'income', 'product_sales')
const GOODS = account('5000', 'Cost of Goods', 'cost_of_goods_sold', 'supplies_materials')
const FREIGHT = account('5100', 'Freight In', 'cost_of_goods_sold', 'freight_delivery')
const OLD_STOCK = account('1290', 'Old Stock', 'other_current_asset', 'inventory', true)
const STOCK = account('1300', 'Stock', 'other_current_asset', 'inventory')
const PREPAID = account('1250', 'Prepaid', 'other_current_asset', 'prepaid_expenses')

// A chart with no Cost of goods sold account
const SMALL = [CHECKING, CONSULTING]
const ACCOUNTS = [FREIGHT, GOODS, PRODUCT_SALES, RETAINERS, CONSULTING, CHECKING]
const STOCK_ACCOUNTS = [...ACCOUNTS, PREPAID, OLD_STOCK, STOCK]

const without = (accounts: readonly DefaultAccount[], ...numbers: string[]) =>
    accounts.filter(found => !numbers.includes(found.number ?? ''))

describe('defaultIncomeAccount', () => {
    test('is the first active account of the detail type of the product type', () => {
        expect(defaultIncomeAccount(ACCOUNTS, 'service')).toBe(idOf('4000'))
        expect(defaultIncomeAccount(ACCOUNTS, 'non_inventory')).toBe(idOf('4100'))
    })

    test('falls back to the first active Income account', () => {
        expect(defaultIncomeAccount(without(ACCOUNTS, '4000'), 'service')).toBe(idOf('4100'))
        expect(defaultIncomeAccount(without(ACCOUNTS, '4100'), 'non_inventory')).toBe(idOf('4000'))
    })

    test('is empty with no Income account, and for a bundle', () => {
        const noIncome = without(ACCOUNTS, '4000', '4050', '4100')
        expect(defaultIncomeAccount(noIncome, 'service')).toBe('')
        expect(defaultIncomeAccount(noIncome, 'non_inventory')).toBe('')
        expect(defaultIncomeAccount(ACCOUNTS, 'bundle')).toBe('')
    })

    // The order of the chart: a sub-account comes with its parent, and not where its number is
    test('follows the order of the chart', () => {
        const parent = account('4200', 'Fees', 'income', 'other_primary_income')
        const child = { ...account('4001', 'Audit', 'income', 'service_income'), parent: parent.id }
        const later = account('4150', 'Support', 'income', 'service_income')
        expect(defaultIncomeAccount([parent, child, later], 'service')).toBe(later.id)
    })
})

describe('defaultExpenseAccount', () => {
    test('is the first active Cost of goods sold account, else none', () => {
        expect(defaultExpenseAccount(ACCOUNTS)).toBe(idOf('5000'))
        expect(defaultExpenseAccount(SMALL)).toBe('')
        const closed = ACCOUNTS.map(a => (a.number === '5000' ? { ...a, inactive: true } : a))
        expect(defaultExpenseAccount(closed)).toBe(idOf('5100'))
    })
})

describe('defaultAssetAccount', () => {
    test('is the first active Inventory account, else none', () => {
        expect(defaultAssetAccount(STOCK_ACCOUNTS)).toBe(idOf('1300'))
        expect(defaultAssetAccount(without(STOCK_ACCOUNTS, '1300'))).toBe('')
        expect(defaultAssetAccount(ACCOUNTS)).toBe('')
    })
})

describe('newProductValues', () => {
    test('starts an Inventory item purchased and taxable, with its three accounts', () => {
        expect(newProductValues('inventory', STOCK_ACCOUNTS)).toEqual({
            ...EMPTY_PRODUCT_FIELDS,
            type: 'inventory',
            income_account: idOf('4100'),
            expense_account: idOf('5000'),
            asset_account: idOf('1300'),
            purchases: true,
            taxable: true,
        })
        expect(newProductValues('inventory', ACCOUNTS).asset_account).toBe('')
    })

    test('starts a service with no expense account in a chart that has none', () => {
        expect(newProductValues('service', SMALL)).toEqual({
            ...EMPTY_PRODUCT_FIELDS,
            income_account: idOf('4000'),
        })
    })

    test('starts a non-inventory item with both defaults, taxable, and no stock', () => {
        expect(newProductValues('non_inventory', STOCK_ACCOUNTS)).toEqual({
            ...EMPTY_PRODUCT_FIELDS,
            type: 'non_inventory',
            income_account: idOf('4100'),
            expense_account: idOf('5000'),
            taxable: true,
        })
    })

    test('starts a bundle with no account, not taxable', () => {
        expect(newProductValues('bundle', ACCOUNTS)).toEqual({
            ...EMPTY_PRODUCT_FIELDS,
            type: 'bundle',
        })
    })
})
