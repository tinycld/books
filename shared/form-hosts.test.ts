// The form host of products. Customers and vendors have their checks in `server/masters-parties.test.ts`

import { validateDefinitionForHost } from '@tinycld/core/shared/lib/forms/definition'
import { defaultDefinitionFor, hostDefSchema } from '@tinycld/core/shared/lib/forms/host'
import { describe, expect, test } from 'vitest'
import schema from '../schema'
import { productHost } from './form-hosts'

const host = () => hostDefSchema.parse(productHost)

// [key, label, kind, required, component]
const BUILTINS = [
    ['type', 'Type', 'custom', true, 'ProductTypeField'],
    ['name', 'Name', 'custom', true, 'ProductNameField'],
    ['code', 'Code', 'custom', false, 'ProductCodeField'],
    ['vendor_part_no', 'Vendor part no.', 'text', false, undefined],
    ['sales_description', 'Sales description', 'textarea', false, undefined],
    ['items', 'Bundle items', 'table', false, undefined],
    ['price', 'Sales price', 'custom', false, 'MoneyField'],
    ['income_account', 'Income account', 'custom', false, 'IncomeAccountField'],
    ['taxable', 'Taxable', 'toggle', false, undefined],
    ['purchases', 'I purchase this from a vendor', 'toggle', false, undefined],
    ['purchase_description', 'Purchase description', 'textarea', false, undefined],
    ['cost', 'Cost', 'custom', false, 'MoneyField'],
    ['expense_account', 'Expense account', 'custom', false, 'ExpenseAccountField'],
    ['asset_account', 'Inventory asset account', 'custom', false, 'AssetAccountField'],
    ['preferred_vendor', 'Preferred vendor', 'custom', false, 'PreferredVendorField'],
    ['opening_quantity', 'Opening quantity', 'custom', false, 'QuantityField'],
    ['opening_value', 'Opening value', 'custom', false, 'MoneyField'],
    ['opening_date', 'Opening stock as of', 'custom', false, 'OpeningDateField'],
    ['reorder_point', 'Reorder point', 'custom', false, 'QuantityField'],
] as const

describe('the form host of products', () => {
    test('has its key, label, collection and columns', () => {
        expect(host()).toMatchObject({
            key: 'books:product',
            label: 'Product or service',
            collection: 'books/products',
            formColumn: 'form',
            fieldsColumn: 'fields',
        })
    })

    // A custom key of a form must never be that of a column
    test('names each column', () => {
        const fields = Object.keys(schema.compiled.collections.products?.fields ?? {})
        expect([...host().columns].sort()).toEqual([...new Set(['id', ...fields])].sort())
        for (const { key, storage } of host().builtin) {
            if (storage === 'column') expect(fields).toContain(key)
        }
    })

    test('declares the built-ins in order', () => {
        expect(host().builtin.map(b => [b.key, b.label, b.kind, b.required, b.component])).toEqual(
            BUILTINS.map(entry => [...entry])
        )
        const custom = host().builtin.filter(b => b.kind === 'custom')
        expect(custom.map(b => b.chrome)).toEqual(custom.map(() => 'cell'))
    })

    test('keeps the bundle items in their own rows', () => {
        const items = host().builtin.find(b => b.key === 'items')
        expect(items?.storage).toBe('rows')
        expect(items?.columns).toEqual([
            expect.objectContaining({
                key: 'product',
                label: 'Product or service',
                kind: 'text',
                required: true,
                component: 'BundleProductCell',
            }),
            expect.objectContaining({
                key: 'quantity',
                label: 'Qty',
                kind: 'number',
                required: true,
                min: 0.01,
                max: 1_000_000,
            }),
        ])
    })

    test('gives a default form that passes the checks of the host', () => {
        const definition = defaultDefinitionFor(host())
        expect(validateDefinitionForHost(definition, host())).toEqual([])
        expect(definition.pages.map(page => page.title)).toEqual(['Product or service'])
        const ofWidth = (width: string) =>
            definition.fields.filter(field => field.width === width).map(field => field.key)
        expect(ofWidth('half')).toEqual([
            'name',
            'vendor_part_no',
            'price',
            'income_account',
            'cost',
            'expense_account',
            'asset_account',
            'preferred_vendor',
            'reorder_point',
        ])
        expect(ofWidth('third')).toEqual(['opening_quantity', 'opening_value', 'opening_date'])
        expect(
            definition.fields
                .filter(field => field.description !== undefined)
                .map(field => [field.key, field.description])
        ).toEqual([
            ['taxable', 'Charge sales tax on this item when it is sold.'],
            ['opening_date', 'The date the opening quantity and value are counted on.'],
            ['reorder_point', 'The quantity on hand at which you buy more.'],
        ])
    })

    test('hides the purchase fields while purchasing is off', () => {
        const [rule, ...others] = defaultDefinitionFor(host()).rules
        expect(others).toEqual([])
        expect(rule?.when.map(c => [c.field, c.op])).toEqual([['purchases', 'is_false']])
        expect(rule?.actions.map(a => [a.action, a.field])).toEqual([
            ['hide', 'purchase_description'],
            ['hide', 'cost'],
            ['hide', 'expense_account'],
        ])
    })
})
