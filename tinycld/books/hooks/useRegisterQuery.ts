import { useLiveQuery } from '@tanstack/react-db'
import { useStore } from '@tinycld/core/lib/pocketbase'
import { useRecord } from '@tinycld/core/lib/use-record'
import { useMemo } from 'react'
import { bookKey, inBook } from '../lib/book-query'
import type { LiveRecovery } from '../lib/live-recovery'
import {
    anyActivityQuery,
    openingTotalsQuery,
    registerLinesQuery,
    reversalOriginsQuery,
    subAccountQuery,
} from '../lib/register-query'
import { fiscalStartMonth, type RegisterRange } from '../lib/register-range'
import type { BooksAccounts } from '../types'
import { useBookId } from './useBook'

export type RegisterAccount = BooksAccounts

// A function receives the fiscal year start month, so the range waits for the settings query this hook runs.
export type RegisterRangeInput =
    | RegisterRange
    | null
    | ((fiscalYearStartMonth: number) => RegisterRange)

function resolveRange(input: RegisterRangeInput, month: number, isSettingsReady: boolean) {
    if (typeof input !== 'function') return input
    return isSettingsReady ? input(month) : null
}

export function useRegisterQuery(accountId: string, rangeInput: RegisterRangeInput) {
    const bookId = useBookId()
    const [accountsCollection, linesCollection, entriesCollection, balancesCollection] = useStore(
        'books_accounts',
        'books_journal_lines',
        'books_journal_entries',
        'books_account_balances'
    )
    const [
        settingsCollection,
        customersCollection,
        vendorsCollection,
        reconcileLinesCollection,
        reconciliationsCollection,
    ] = useStore(
        'books_settings',
        'books_customers',
        'books_vendors',
        'books_reconcile_lines',
        'books_reconciliations'
    )
    const parties = { customers: customersCollection, vendors: vendorsCollection }
    const settingsQuery = useLiveQuery({
        query: query =>
            query
                .from({ settings: settingsCollection })
                .where(({ settings }) => inBook(settings.book, bookId)),
        queryKey: bookKey(bookId, 'books.register.settings'),
    })
    const fiscalMonth = fiscalStartMonth(settingsQuery.data?.[0])
    const range = resolveRange(rangeInput, fiscalMonth, settingsQuery.isReady)
    const { record: account, isLoading: isAccountLoading } = useRecord(
        accountsCollection,
        accountId
    )
    const linesQuery = useLiveQuery({
        query: query =>
            range
                ? registerLinesQuery(
                      linesCollection,
                      entriesCollection,
                      accountId,
                      range,
                      parties,
                      reconcileLinesCollection,
                      reconciliationsCollection,
                      bookId
                  )(query)
                : undefined,
        queryKey: bookKey(bookId, 'books.register.lines', accountId, range?.start, range?.end),
    })
    const openingQuery = useLiveQuery({
        query: query =>
            range
                ? openingTotalsQuery(balancesCollection, accountId, range, bookId)(query)
                : undefined,
        queryKey: bookKey(bookId, 'books.register.opening', accountId, range?.start),
    })
    const subAccountResult = useLiveQuery({
        query: query =>
            range ? subAccountQuery(accountsCollection, accountId, bookId)(query) : undefined,
        queryKey: bookKey(bookId, 'books.register.sub-account', accountId, range === null),
    })
    const activityQuery = useLiveQuery({
        query: query =>
            range ? anyActivityQuery(balancesCollection, accountId, bookId)(query) : undefined,
        queryKey: bookKey(bookId, 'books.register.activity', accountId, range === null),
    })

    const originIds = [
        ...new Set((linesQuery.data ?? []).map(line => line.entryRecord?.reverses ?? '')),
    ]
        .filter(id => id !== '')
        .sort()
    const originsQuery = useLiveQuery({
        query: query =>
            originIds.length > 0
                ? reversalOriginsQuery(entriesCollection, originIds, bookId)(query)
                : undefined,
        queryKey: bookKey(bookId, 'books.register.origins', ...originIds),
    })

    const originRows = originsQuery.data
    const lineRows = linesQuery.data
    const lines = useMemo(() => {
        const originNumbers = new Map((originRows ?? []).map(o => [o.id, o.number]))
        return (lineRows ?? []).map(line => ({
            ...line,
            reversesNumber: originNumbers.get(line.entryRecord?.reverses ?? '') ?? '',
        }))
    }, [lineRows, originRows])
    const opening = openingQuery.data?.[0]
    const priorTotals = {
        debit: opening?.debit_total ?? 0,
        credit: opening?.credit_total ?? 0,
    }

    // The register screen merges this with its own reads (mergeRecoveries), so one Retry
    // recovers every failed read once.
    const recovery: LiveRecovery = {
        queries: [
            settingsQuery,
            linesQuery,
            openingQuery,
            subAccountResult,
            activityQuery,
            originsQuery,
        ].map(q => q.collection),
        sources: [
            settingsCollection,
            accountsCollection,
            linesCollection,
            entriesCollection,
            balancesCollection,
            customersCollection,
            vendorsCollection,
            reconcileLinesCollection,
            reconciliationsCollection,
        ],
    }

    return {
        range,
        account,
        lines,
        priorTotals,
        hasSubAccounts: (subAccountResult.data?.length ?? 0) > 0,
        hasAnyActivity: (activityQuery.data?.length ?? 0) > 0,
        isReady: range !== null && !isAccountLoading && linesQuery.isReady && openingQuery.isReady,
        isError: [
            linesQuery,
            openingQuery,
            subAccountResult,
            activityQuery,
            settingsQuery,
            originsQuery,
        ].some(q => q.isError),
        recovery,
    }
}
