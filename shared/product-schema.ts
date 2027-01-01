// The columns that the form of a product writes, and what a new product starts with

import { z } from 'zod'
import { PRODUCT_TYPE_KEYS, type ProductType } from './product-types'

// A form leaves out a text column that has no value, and a patch holds only what changed
const optionalText = z.string().optional()

// Every key is optional: a form leaves out a key that it has no value for, and a patch holds only what changed. Strict,
// so a column that the product does not have is refused
export const productColumnsSchema = z.strictObject({
    type: z.enum(PRODUCT_TYPE_KEYS).optional(),
    name: optionalText,
    code: optionalText,
    vendor_part_no: optionalText,
    sales_description: optionalText,
    price: z.number().optional(),
    income_account: optionalText,
    taxable: z.boolean().optional(),
    purchases: z.boolean().optional(),
    purchase_description: optionalText,
    cost: z.number().optional(),
    expense_account: optionalText,
    asset_account: optionalText,
    preferred_vendor: optionalText,
    opening_quantity: z.number().optional(),
    opening_value: z.number().optional(),
    opening_date: optionalText,
    reorder_point: z.number().optional(),
})

export type ProductColumns = z.infer<typeof productColumnsSchema>

// What a bundle stores in the columns that it does not use. The toggle that a form hides can still be on
const BUNDLE_EMPTY_COLUMNS: ReadonlyMap<string, unknown> = new Map<string, unknown>([
    ['price', 0],
    ['cost', 0],
    ['income_account', ''],
    ['expense_account', ''],
    ['purchase_description', ''],
    ['purchases', false],
    ['taxable', false],
])

const MONEY_KEYS: ReadonlySet<string> = new Set(['price', 'cost', 'opening_value'])

// The server counts these. The values of the loaded record can reach a save
const SERVER_OWNED_KEYS: ReadonlySet<string> = new Set(['quantity_on_hand', 'stock_value'])

const isMoneyText = (key: string, value: unknown) =>
    MONEY_KEYS.has(key) && typeof value !== 'number'

/**
 * The columns to write for a product of `type`. A money field that is hidden at the save is not validated and can hold
 * the text of its input, so a text in one is dropped and the stored value stays. The own price, cost, accounts and
 * purchase fields of a bundle are written empty. A key that the form did not send stays absent.
 */
export function productColumnsFor(type: ProductType, columns: Record<string, unknown>) {
    const written = Object.entries(columns)
        .filter(([key, value]) => !SERVER_OWNED_KEYS.has(key) && !isMoneyText(key, value))
        .map(([key, value]) =>
            type === 'bundle' && BUNDLE_EMPTY_COLUMNS.has(key)
                ? [key, BUNDLE_EMPTY_COLUMNS.get(key)]
                : [key, value]
        )
    return productColumnsSchema.safeParse(Object.fromEntries(written))
}

// A field with no start value becomes `undefined` in the values of the form when its input mounts, and then a value
// that is typed and deleted again does not compare equal to the start
export const EMPTY_PRODUCT_FIELDS: Required<ProductColumns> = {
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
}

/** The base of an insert, so a column that the form left out is stored empty. */
export const EMPTY_PRODUCT_COLUMNS: Required<ProductColumns> & { inactive: boolean } = {
    ...EMPTY_PRODUCT_FIELDS,
    inactive: false,
}
