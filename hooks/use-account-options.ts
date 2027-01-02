// The accounts that a line of an entry can take, in the order and with the depth of the chart
import { useState } from 'react'
import { buildAccountTree, defaultSort, type TreeNode } from '../shared/account-tree'
import { type Account, useAccounts } from './use-accounts'

export const accountLabel = (account: { number: string; name: string }) =>
    `${account.number} ${account.name}`.trim()

/** `stored` are the accounts of the saved lines: an inactive one stays a choice of the form. */
export function accountOptions(accounts: Account[], stored: ReadonlySet<string>) {
    const options: { value: string; label: string; indent: number }[] = []
    const walk = ({ account, depth, children }: TreeNode<Account>) => {
        if (!account.inactive || stored.has(account.id)) {
            options.push({ value: account.id, label: accountLabel(account), indent: depth - 1 })
        }
        for (const child of children) walk(child)
    }
    for (const root of buildAccountTree(accounts, defaultSort)) walk(root)
    return options
}

export function useAccountOptions(storedIds: readonly string[]) {
    const { accounts, isReady, isError, retry } = useAccounts()
    // Each line gets the same list, so the list must keep its identity while nothing changes
    const key = JSON.stringify([
        storedIds,
        accounts.map(a => [a.id, a.number, a.name, a.parent, a.type, a.inactive]),
    ])
    const [held, setHeld] = useState(() => ({
        key,
        options: accountOptions(accounts, new Set(storedIds)),
    }))
    if (held.key !== key) {
        setHeld({ key, options: accountOptions(accounts, new Set(storedIds)) })
    }
    return { options: held.options, isReady, isError, retry }
}

export type AccountOption = ReturnType<typeof accountOptions>[number]
