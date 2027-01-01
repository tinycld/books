import { describe, expect, test } from 'vitest'
import { EMPTY_PRODUCT_COLUMNS, EMPTY_PRODUCT_FIELDS, productColumnsFor } from './product-schema'
import type { ProductType } from './product-types'

function columnsOf(type: ProductType, columns: Record<string, unknown>) {
    const result = productColumnsFor(type, columns)
    if (!result.success) throw new Error(`refused ${JSON.stringify(columns)}`)
    return result.data as Record<string, unknown>
}

/** The fields that the schema refuses, and the keys that it does not have. */
function refusedOf(type: ProductType, columns: Record<string, unknown>) {
    const result = productColumnsFor(type, columns)
    if (result.success) throw new Error(`accepted ${JSON.stringify(columns)}`)
    return result.error.issues.flatMap(issue =>
        issue.code === 'unrecognized_keys' ? issue.keys : [String(issue.path[0])]
    )
}

describe('productColumnsFor', () => {
    test('returns exactly the keys that the form sent', () => {
        expect(columnsOf('service', { name: 'A', price: 1250 })).toEqual({ name: 'A', price: 1250 })
    })

    test.each([
        ['a number in name', { name: 42 }, ['name']],
        ['a type outside the product types', { type: 'subscription' }, ['type']],
        ['a column the product does not have', { parent: 'x' }, ['parent']],
        ['a taxable that is not on or off', { taxable: 'yes' }, ['taxable']],
        ['a field of the server', { low_stock: true }, ['low_stock']],
        ['opening quantity text', { opening_quantity: '12.5' }, ['opening_quantity']],
    ])('refuses %s', (_, columns, refused) => {
        expect(refusedOf('service', columns)).toEqual(refused)
    })

    test('writes the own fields of a bundle empty, whatever the form held', () => {
        const columns = columnsOf('bundle', {
            type: 'bundle',
            name: 'Kit',
            price: 500,
            cost: 10,
            income_account: 'acc1',
            expense_account: 'acc2',
            purchase_description: 'x',
            purchases: true,
            taxable: true,
        })
        expect(columns).toEqual({
            type: 'bundle',
            name: 'Kit',
            price: 0,
            cost: 0,
            income_account: '',
            expense_account: '',
            purchase_description: '',
            purchases: false,
            taxable: false,
        })
    })

    test('keeps a taxable service taxable', () => {
        expect(columnsOf('service', { taxable: true })).toEqual({ taxable: true })
    })

    test('sends no emptied key for a bundle edit that changed only its name', () => {
        expect(columnsOf('bundle', { name: 'Kit' })).toEqual({ name: 'Kit' })
    })

    // A money field that the form hides at the save can still hold the text that its input sent
    test('drops the text of a hidden money field', () => {
        const columns = { name: 'A', cost: 'abc', opening_value: 'x', price: 500 }
        expect(columnsOf('non_inventory', columns)).toEqual({ name: 'A', price: 500 })
    })

    test('never writes the quantity on hand or the stock value', () => {
        const columns = { name: 'A', quantity_on_hand: 7, stock_value: 700 }
        expect(columnsOf('service', columns)).toEqual({ name: 'A' })
    })
})

describe('the empty product', () => {
    test('is a service with every text empty, no money, purchasing off and not taxable', () => {
        expect(EMPTY_PRODUCT_FIELDS).toEqual({
            type: 'service',
            name: '',
            code: '',
            vendor_part_no: '',
            sales_description: '',
            price: 0,
            income_account: '',
            taxable: false,
            purchases: false,
            purchase_description: '',
            cost: 0,
            expense_account: '',
            asset_account: '',
            preferred_vendor: '',
            opening_quantity: 0,
            opening_value: 0,
            opening_date: '',
            reorder_point: 0,
        })
        expect(EMPTY_PRODUCT_COLUMNS).toEqual({ ...EMPTY_PRODUCT_FIELDS, inactive: false })
    })
})
