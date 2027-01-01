// What the accounts of a new product are

import { buildAccountTree, defaultSort, type TreeAccount, type TreeNode } from './account-tree'
import { EMPTY_PRODUCT_FIELDS, type ProductColumns } from './product-schema'
import type { ProductType } from './product-types'

export interface DefaultAccount {
    id: string
    name: string
    number?: string | null
    type: string
    detail_type: string
    parent?: string | null
    inactive?: boolean | null
}

// The detail type that the income account of a new product is first looked for by
const INCOME_DETAIL: Record<ProductType, string | null> = {
    service: 'service_income',
    non_inventory: 'product_sales',
    inventory: 'product_sales',
    bundle: null,
}

const inOrder = (nodes: TreeNode<TreeAccount>[]): string[] =>
    nodes.flatMap(node => [node.account.id, ...inOrder(node.children)])

// The active accounts in the order of the chart, which the account selects use
function activeInChartOrder(accounts: readonly DefaultAccount[]): DefaultAccount[] {
    const byId = new Map(accounts.map(account => [account.id, account]))
    const rows = accounts.map(account => ({
        id: account.id,
        name: account.name,
        number: account.number ?? '',
        type: account.type,
        parent: account.parent ?? '',
        inactive: account.inactive ?? false,
        debit_total: 0,
        credit_total: 0,
    }))
    return inOrder(buildAccountTree(rows, defaultSort)).flatMap(id => {
        const account = byId.get(id)
        return account && !account.inactive ? [account] : []
    })
}

/**
 * The first active account with the detail type of the product type, else the first active Income account, else none.
 * A bundle has no income account.
 */
export function defaultIncomeAccount(
    accounts: readonly DefaultAccount[],
    type: ProductType
): string {
    const detail = INCOME_DETAIL[type]
    if (detail === null) return ''
    const chart = activeInChartOrder(accounts)
    const match =
        chart.find(account => account.detail_type === detail) ??
        chart.find(account => account.type === 'income')
    return match?.id ?? ''
}

/** The first active Cost of goods sold account, else none. */
export function defaultExpenseAccount(accounts: readonly DefaultAccount[]): string {
    const match = activeInChartOrder(accounts).find(
        account => account.type === 'cost_of_goods_sold'
    )
    return match?.id ?? ''
}

/** The first active Inventory account, else none. */
export function defaultAssetAccount(accounts: readonly DefaultAccount[]): string {
    const match = activeInChartOrder(accounts).find(
        account => account.type === 'other_current_asset' && account.detail_type === 'inventory'
    )
    return match?.id ?? ''
}

// A new product of these types starts taxable: goods, not work
const TAXABLE_TYPES: ReadonlySet<ProductType> = new Set(['non_inventory', 'inventory'])

/** The first values of the create form. An Inventory item is always purchased. */
export function newProductValues(
    type: ProductType,
    accounts: readonly DefaultAccount[]
): Required<ProductColumns> {
    if (type === 'bundle') return { ...EMPTY_PRODUCT_FIELDS, type }
    const values = {
        ...EMPTY_PRODUCT_FIELDS,
        type,
        income_account: defaultIncomeAccount(accounts, type),
        expense_account: defaultExpenseAccount(accounts),
        taxable: TAXABLE_TYPES.has(type),
    }
    if (type !== 'inventory') return values
    return { ...values, purchases: true, asset_account: defaultAssetAccount(accounts) }
}
