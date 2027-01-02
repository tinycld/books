// What a definition takes from the table of the account types, in the order of that table

import { ACCOUNT_TYPES, type AccountGroup } from '@tinycld/books/shared/account-types'
import { lit, type Node, op } from './build'

export const typesInGroup = (...groups: AccountGroup[]) =>
    ACCOUNT_TYPES.filter(type => groups.includes(type.group)).map(type => type.key)

export const profitAndLossTypes = () => typesInGroup('income', 'expense')

/** A balance of such a type reads credits less debits. */
export const creditNormalTypes = () =>
    ACCOUNT_TYPES.filter(type => type.normal === 'credit').map(type => type.key)

/** The place of a type in the chart, and not in the alphabet of the keys. */
export const typeRank = (type: Node): Node =>
    op(
        'case',
        ...ACCOUNT_TYPES.flatMap(({ key }, at) => [op('eq', type, lit(key)), lit(at + 1)]),
        lit(ACCOUNT_TYPES.length + 1)
    )
