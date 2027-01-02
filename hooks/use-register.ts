// All that the register of one account shows
import { usePackage } from '@ferrobase/client/react'
import { eq } from '@tanstack/db'
import { useLiveQuery } from '@tanstack/react-db'
import { useFocusEffect } from 'one'
import { useCallback, useState } from 'react'
import schema from '../schema'
import {
    amountOfText,
    entryTypeLabel,
    fiscalStartMonth,
    localDay,
    type RangePreset,
    type RegisterOrder,
    rangeForPreset,
    registerBalances,
    registerViewState,
} from '../shared/register'
import { useRegisterStore } from '../stores/register-store'
import { type Account, useAccounts } from './use-accounts'
import { useBook } from './use-book'
import { type RegisterLineRecord, useRegisterLines } from './use-register-lines'
import { useRegisterSums } from './use-register-sums'

const STATUS_LABELS = { draft: 'Draft', posted: 'Posted', void: 'Void' } as const

function toRow(
    line: RegisterLineRecord,
    names: Map<string, string>,
    balances: Map<string, number | null>
) {
    const entry = line.header
    const siblings = [...(line.siblings ?? [])].sort((a, b) => a.position - b.position)
    const other = siblings.find(sibling => sibling.id !== line.id)
    const isSplit = siblings.length > 2
    const typeLabel = entry
        ? entryTypeLabel(entry.origin, entry.doc_type, entry.reversed?.number ?? '')
        : ''
    return {
        id: line.id,
        entryId: line.entry,
        date: line.date ?? '',
        number: entry?.number ?? '',
        typeLabel,
        statusLabel: entry ? STATUS_LABELS[entry.status] : '',
        isVoid: entry?.status === 'void',
        memo: line.memo || entry?.memo || '',
        entryMemo: entry?.memo ?? '',
        accountName: isSplit ? '-Split-' : (names.get(other?.account ?? '') ?? ''),
        debit: line.debit ?? 0,
        credit: line.credit ?? 0,
        balance: balances.get(line.id) ?? null,
        lines: siblings.map(sibling => ({
            id: sibling.id,
            accountName: names.get(sibling.account) ?? '',
            debit: sibling.debit ?? 0,
            credit: sibling.credit ?? 0,
            memo: sibling.memo ?? '',
            isThisAccount: sibling.account === line.account,
        })),
    }
}

export type RegisterRow = ReturnType<typeof toRow>

function useRange(preset: RangePreset) {
    const book = useBook()
    const settings = usePackage('books').collection(schema.settings)
    const { data, isReady, isLoadingError } = useLiveQuery({
        queryKey: ['books-register-settings', book.id],
        query: q => q.from({ settings }).where(({ settings: row }) => eq(row.book, book.id)),
    })
    const month = fiscalStartMonth(data?.[0])
    return {
        range: rangeForPreset(preset, localDay(new Date()), month),
        isReady,
        isError: isLoadingError,
    }
}

/** A later visit starts closed and at the top. At a blur and not at an unmount: a screen under another one stays. */
function useResetOnLeave(accountId: string) {
    useFocusEffect(
        useCallback(
            () => () => {
                const { anchor, reset } = useRegisterStore.getState()
                if (anchor?.accountId === accountId) reset()
            },
            [accountId]
        )
    )
}

function figures(
    account: Account | undefined,
    sums: { opening: string; ending: string } | undefined
) {
    if (!account || !sums) return { opening: null, ending: null }
    return {
        opening: amountOfText(account.type, sums.opening),
        ending: amountOfText(account.type, sums.ending),
    }
}

export function useRegister(accountId: string) {
    const [preset, setPreset] = useState<RangePreset>('this-month')
    const [order, setOrder] = useState<RegisterOrder>('newest')
    const accounts = useAccounts()
    const account = accounts.accounts.find(each => each.id === accountId)
    const names = new Map(accounts.accounts.map(each => [each.id, each.name]))
    const period = useRange(preset)
    const lines = useRegisterLines(accountId, period.range, order)
    const start = useRegisterSums(accountId, period.range)
    useResetOnLeave(accountId)

    const balances =
        account && start.sums
            ? registerBalances(account.type, lines.rows, order, start.sums)
            : new Map<string, number | null>()
    const rows = lines.rows.map(line => toRow(line, names, balances))
    const { opening, ending } = figures(account, start.sums)
    // An account that is gone has no sums to read
    const isGone = accounts.isReady && !accounts.isError && account === undefined
    const isHeaderReady = accounts.isReady && period.isReady && Boolean(start.sums)
    const state = isGone
        ? 'not-found'
        : registerViewState({
              isReady: isHeaderReady && lines.isReady,
              isError:
                  accounts.isError ||
                  period.isError ||
                  lines.isError ||
                  (start.isError && !start.sums),
              hasAccount: account !== undefined,
              hasRows: rows.length > 0,
              hasAnyActivity: Boolean(account?.debit_total || account?.credit_total),
          })
    // The opening balance is the earliest row, so it shows only where the list holds the start of the range
    const hasStart = order === 'oldest' || !lines.hasMore

    return {
        accountId,
        account,
        currency: account?.currency || 'USD',
        hasSubAccounts: accounts.accounts.some(each => each.parent === accountId),
        state,
        // Only the lines are not there yet, as after a change of the order
        isListLoading: state === 'loading' && isHeaderReady,
        rows,
        openingBalance: opening,
        endingBalance: ending,
        showOpeningRow: hasStart && (opening !== 0 || rows.length > 0),
        isSumsStale: start.isError && Boolean(start.sums),
        isSumsPending: start.isReadingAgain,
        range: period.range,
        preset,
        setPreset: (next: RangePreset) => {
            useRegisterStore.getState().reset()
            setPreset(next)
        },
        order,
        // The new list starts at its top, away from the entry that is open
        toggleOrder: () => {
            useRegisterStore.getState().reset()
            setOrder(order === 'newest' ? 'oldest' : 'newest')
        },
        lines,
        retrySums: start.retry,
        retry: () => {
            accounts.retry()
            lines.retry()
            start.retry()
        },
    }
}

export type RegisterModel = ReturnType<typeof useRegister>
