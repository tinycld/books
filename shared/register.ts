// What the register of an account computes: its date ranges, its balances, its states and the labels of its rows

import type { Rpc } from '../ferrobase-rpc'
import { ownBalance } from './account-tree'
import { ENTRY_TYPE_LABELS } from './entry-type-labels'

export type RangePreset =
    | 'this-month'
    | 'last-month'
    | 'this-quarter'
    | 'this-fiscal-year'
    | 'last-fiscal-year'

export const RANGE_PRESETS: readonly { id: RangePreset; label: string }[] = [
    { id: 'this-month', label: 'This month' },
    { id: 'last-month', label: 'Last month' },
    { id: 'this-quarter', label: 'This quarter' },
    { id: 'this-fiscal-year', label: 'This fiscal year' },
    { id: 'last-fiscal-year', label: 'Last fiscal year' },
]

export interface RegisterRange {
    from: string
    to: string
}

// Month arithmetic runs on a year * 12 + month index, so no Date rollover or time zone applies
const monthIndexOf = (day: string) => Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7)) - 1

function firstDayOf(monthIndex: number): string {
    const month = String((monthIndex % 12) + 1).padStart(2, '0')
    return `${String(Math.floor(monthIndex / 12)).padStart(4, '0')}-${month}-01`
}

function lastDayBefore(monthIndex: number): string {
    // Day 0 of a month is the last day of the month before it
    const day = new Date(Date.UTC(Math.floor(monthIndex / 12), monthIndex % 12, 0)).getUTCDate()
    return `${firstDayOf(monthIndex - 1).slice(0, 8)}${String(day).padStart(2, '0')}`
}

export function rangeForPreset(
    preset: RangePreset,
    today: string,
    fiscalYearStartMonth: number
): RegisterRange {
    const now = monthIndexOf(today)
    const month = Number(today.slice(5, 7))
    const startYear = Number(today.slice(0, 4)) - (month >= fiscalYearStartMonth ? 0 : 1)
    const fiscalStart = startYear * 12 + fiscalYearStartMonth - 1
    switch (preset) {
        case 'this-month':
            return { from: firstDayOf(now), to: today }
        case 'last-month':
            return { from: firstDayOf(now - 1), to: lastDayBefore(now) }
        case 'this-quarter':
            return { from: firstDayOf(now - ((now - fiscalStart) % 3)), to: today }
        case 'this-fiscal-year':
            return { from: firstDayOf(fiscalStart), to: today }
        case 'last-fiscal-year':
            return { from: firstDayOf(fiscalStart - 12), to: lastDayBefore(fiscalStart) }
    }
}

export function fiscalStartMonth(
    settings: { fiscal_year_start_month?: number | null } | undefined
): number {
    const month = settings?.fiscal_year_start_month ?? 1
    return Number.isInteger(month) && month >= 1 && month <= 12 ? month : 1
}

/** A sum of debits less credits from the server, on the normal side of the account. Null: not exact as a number. */
export const amountOfText = (accountType: string, net: string) =>
    ownBalance(accountType, Number(net), 0)

export type RegisterOrder = 'newest' | 'oldest'

interface BalanceRow {
    id: string
    debit: number
    credit: number
}

/** The sums of debits less credits before the first day of the range and after its last one, as the server says them. */
export type RegisterSums = Rpc['books.registerStart']['result']

/**
 * The balance after each line of `rows`, by its id. The rows are the part of the range that the list holds, with no
 * line missing: it starts at the newest line, so at the ending balance, or at the oldest one, so at the opening
 * balance. Null: a number cannot hold the balance to the cent.
 */
export function registerBalances(
    accountType: string,
    rows: readonly BalanceRow[],
    order: RegisterOrder,
    sums: RegisterSums
): Map<string, number | null> {
    const balances = new Map<string, number | null>()
    // Debits less credits. A number past 2^53 stays not exact
    let net = exact(Number(order === 'newest' ? sums.ending : sums.opening))
    for (const row of rows) {
        if (order === 'oldest') net = exact(net + row.debit - row.credit)
        balances.set(row.id, ownBalance(accountType, net, 0))
        if (order === 'newest') net = exact(net - row.debit + row.credit)
    }
    return balances
}

const exact = (value: number) => (Number.isSafeInteger(value) ? value : Number.NaN)

export type RegisterViewState =
    | 'loading'
    | 'error'
    | 'not-found'
    | 'empty'
    | 'empty-range'
    | 'ready'

export function registerViewState(input: {
    isError: boolean
    isReady: boolean
    hasAccount: boolean
    hasRows: boolean
    hasAnyActivity: boolean
}): RegisterViewState {
    if (input.isError) return 'error'
    if (!input.isReady) return 'loading'
    if (!input.hasAccount) return 'not-found'
    if (input.hasRows) return 'ready'
    return input.hasAnyActivity ? 'empty-range' : 'empty'
}

const DAY_FORMAT = new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
})

/** "Jan 5, 2027". */
export function formatDay(day: string): string {
    const [year = 0, month = 1, date = 1] = day.split('-').map(Number)
    return DAY_FORMAT.format(Date.UTC(year, month - 1, date))
}

/** The day of the device, which the presets count from. */
export function localDay(now: Date): string {
    const month = String(now.getMonth() + 1).padStart(2, '0')
    return `${now.getFullYear()}-${month}-${String(now.getDate()).padStart(2, '0')}`
}

/** A draft that was never posted has no number. */
export const entryNumberLabel = (number: string) => (number === '' ? '—' : number)

const { origins, docTypes, reversalOrigins } = ENTRY_TYPE_LABELS

const labelOf = (labels: Record<string, string>, key: string) =>
    Object.hasOwn(labels, key) ? labels[key] : undefined

/** "Journal entry", "Transfer", "Void reversal of TR-3". */
export function entryTypeLabel(origin: string, docType: string, reversesNumber: string): string {
    const isReversal = (reversalOrigins as readonly string[]).includes(origin)
    const ofDocument = labelOf(docTypes, docType)
    if (ofDocument !== undefined && !isReversal) return ofDocument
    const label = labelOf(origins, origin) ?? origins.manual
    return isReversal && reversesNumber !== '' ? `${label} of ${reversesNumber}` : label
}
