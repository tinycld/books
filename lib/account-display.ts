// How the chart shows an account: the labels of its kind, and its balance
import { formatMoney } from '@tinycld/core/shared/lib/money'
import { type AccountGroup, accountTypeDef } from '../shared/account-types'

export function accountDisplay(type: string, detailType: string) {
    const def = accountTypeDef(type)
    const detail = def?.detailTypes.find(each => each.key === detailType)
    // A key that this build does not know stays visible
    return {
        typeLabel: def?.label ?? type,
        detailLabel: detail?.label ?? detailType,
        group: (def?.group ?? null) as AccountGroup | null,
    }
}

/** A list that loads, or that did not load, says nothing about an account that it lacks. */
export const isAccountGone = ({ isLoaded, account }: { isLoaded: boolean; account: unknown }) =>
    isLoaded && account === undefined

export const GROUP_LABELS: Record<AccountGroup, { one: string; many: string }> = {
    asset: { one: 'Asset', many: 'Assets' },
    liability: { one: 'Liability', many: 'Liabilities' },
    equity: { one: 'Equity', many: 'Equity' },
    income: { one: 'Income', many: 'Income' },
    expense: { one: 'Expense', many: 'Expenses' },
}

// Null is a balance that a number cannot hold to the cent
export const balanceText = (balance: number | null, currency: string) =>
    balance === null ? 'Too large' : formatMoney(balance, currency)

export const balanceTone = (balance: number | null) =>
    balance === null ? 'text-danger' : 'text-foreground'
