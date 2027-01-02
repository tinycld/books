// What a check of the balances of a book finds, and the report that a rebuild keeps in its run. Server code writes it
// and a screen reads it. An amount is the text of a number of minor units: a damaged sum can be above what a number of
// JavaScript holds

import type { RepairCause } from './messages'

export interface BalanceDrift {
    account: string
    period: string
    storedDebit: string
    storedCredit: string
    ledgerDebit: string
    ledgerCredit: string
    storedMonthStart: string
}

export interface TotalDrift {
    account: string
    storedDebit: string
    storedCredit: string
    ledgerDebit: string
    ledgerCredit: string
}

export interface EntryDrift {
    entry: string
    number: string
    status: string
    total: string
    debits: string
    credits: string
}

export interface LineDrift {
    line: string
    entry: string
    entryStatus: string
    posted: boolean
    date: string
    entryDate: string
}

interface Lists {
    balances: BalanceDrift[]
    totals: TotalDrift[]
    entries: EntryDrift[]
    lines: LineDrift[]
}

export type DriftKind = keyof Lists

/** Each list has at most `LISTED` rows, and each count is of all. */
export interface BookDrifts extends Lists {
    counts: Record<DriftKind, number>
}

/** A month that a run could not rebuild, or the reason that a run ended. `period` is `''` for the whole run. */
export interface RepairFailure {
    period: string
    message: string
}

export interface RepairReport extends BookDrifts {
    failures: RepairFailure[]
    failureCount: number
}

export const LISTED = 100
/** The `maxBytes` of `repair_runs.report` */
export const REPORT_MAX_BYTES = 256 * 1024

// A text of a damaged row has no limit, and one character can be 6 bytes of JSON
const CLIPPED = 32

const clip = <T extends object>(row: T) =>
    Object.fromEntries(
        Object.entries(row).map(([key, value]) => [
            key,
            typeof value === 'string' ? value.slice(0, CLIPPED) : value,
        ])
    ) as T

export const noDrifts = (): BookDrifts => ({
    balances: [],
    totals: [],
    entries: [],
    lines: [],
    counts: { balances: 0, totals: 0, entries: 0, lines: 0 },
})

const listed = <T extends object>(a: T[], b: T[]) => [...a, ...b].slice(0, LISTED).map(clip)

export function joinDrifts(a: BookDrifts, b: Partial<BookDrifts>): BookDrifts {
    const counts = b.counts ?? noDrifts().counts
    return {
        balances: listed(a.balances, b.balances ?? []),
        totals: listed(a.totals, b.totals ?? []),
        entries: listed(a.entries, b.entries ?? []),
        lines: listed(a.lines, b.lines ?? []),
        counts: {
            balances: a.counts.balances + (counts.balances ?? 0),
            totals: a.counts.totals + (counts.totals ?? 0),
            entries: a.counts.entries + (counts.entries ?? 0),
            lines: a.counts.lines + (counts.lines ?? 0),
        },
    }
}

export const emptyReport = (): RepairReport => ({
    ...noDrifts(),
    failures: [],
    failureCount: 0,
})

export const addDrifts = (report: RepairReport, drifts: Partial<BookDrifts>): RepairReport => ({
    ...report,
    ...joinDrifts(report, drifts),
})

export function addFailure(report: RepairReport, failure: RepairFailure): RepairReport {
    // The reason of the whole run comes last, and has its place also in a full list
    const kept = failure.period === '' ? LISTED - 1 : LISTED
    return {
        ...report,
        failures: [...report.failures.slice(0, kept), failure].slice(0, LISTED),
        failureCount: report.failureCount + 1,
    }
}

/**
 * Why a step failed. The sums are too large when SQLite cannot add them, or when a month row or a total refuses its
 * sum. Another constraint is another fault
 */
export function causeOf(error: { code?: string; message?: string }): RepairCause {
    if (error.code === 'hook_timeout') return 'time'
    const isTooLarge = /integer overflow|ck_books_account_(balances|totals)_(debit|credit)_total/
    return isTooLarge.test(String(error.message)) ? 'overflow' : 'other'
}

const LOGGED = 10

/**
 * What the log says of the entries and lines of one month that a run cannot repair, or nothing. The log leaves the
 * server, so it has no amount; the report of the run has the list
 */
export function logOf({ entries, counts }: BookDrifts) {
    if (counts.entries === 0 && counts.lines === 0) return null
    return {
        entryCount: counts.entries,
        lineCount: counts.lines,
        entries: entries.slice(0, LOGGED).map(drift => drift.entry),
    }
}

// A run of a job has 30 s, and a step can start at the end of the run time
const MAX_JOB_RUN_MS = 8000

export const jobRunMsOf = (setting: unknown) => Math.min(Number(setting), MAX_JOB_RUN_MS)
