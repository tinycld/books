// What the chart shows: the filters, the order, the folded parents and the ticked rows
import { useState } from 'react'
import {
    buildAccountTree,
    defaultSort,
    flattenAccountTree,
    nextSort,
    parentIds,
    type SortKey,
} from '../shared/account-tree'
import type { AccountGroup } from '../shared/account-types'
import type { Account } from './use-accounts'

function toggled(set: ReadonlySet<string>, id: string) {
    const next = new Set(set)
    if (!next.delete(id)) next.add(id)
    return next
}

export function useAccountTree(accounts: Account[]) {
    const [query, setQuery] = useState('')
    const [group, setGroup] = useState<AccountGroup | ''>('')
    const [showInactive, setShowInactive] = useState(false)
    const [sort, setSort] = useState(defaultSort)
    const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set())
    const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set())

    const tree = buildAccountTree(accounts, sort)
    const rows = flattenAccountTree(tree, { collapsed, query, group, showInactive, sort })
    const parents = parentIds(tree)
    const areAllCollapsed = parents.length > 0 && parents.every(id => collapsed.has(id))
    // A ticked row that a filter hides takes no part in a batch
    const selected = rows.filter(row => ticked.has(row.node.account.id))

    return {
        rows,
        query,
        setQuery,
        group,
        toggleGroup: (next: AccountGroup) => setGroup(held => (held === next ? '' : next)),
        showInactive,
        setShowInactive,
        sort,
        sortBy: (key: SortKey) => setSort(held => nextSort(held, key)),
        canToggleAll: query === '' && parents.length > 0,
        areAllCollapsed,
        toggleAll: () => setCollapsed(new Set(areAllCollapsed ? [] : parents)),
        toggleCollapsed: (id: string) => setCollapsed(held => toggled(held, id)),
        isFiltered: query !== '' || group !== '',
        filterCount: (group === '' ? 0 : 1) + (showInactive ? 1 : 0),
        hasHiddenInactive: !showInactive && accounts.some(account => account.inactive),
        clearFilters: () => {
            setQuery('')
            setGroup('')
        },
        ticked,
        toggleTicked: (id: string) => setTicked(held => toggled(held, id)),
        untick: (ids: string[]) =>
            setTicked(held => new Set([...held].filter(id => !ids.includes(id)))),
        // Deepest first: a parent cannot be inactive above an active child
        selectedIds: [...selected]
            .sort(
                (a, b) =>
                    b.node.depth - a.node.depth ||
                    a.node.account.id.localeCompare(b.node.account.id)
            )
            .map(row => row.node.account.id),
    }
}

export type AccountTree = ReturnType<typeof useAccountTree>
export type TreeRowView = AccountTree['rows'][number]
