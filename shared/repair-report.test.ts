// The report of a rebuild: what it lists, what it counts and how large it can be

import { describe, expect, it } from 'vitest'
import { REPAIR_TOTALS, repairFailedMessage } from './messages'
import {
    addDrifts,
    addFailure,
    causeOf,
    emptyReport,
    jobRunMsOf,
    LISTED,
    logOf,
    noDrifts,
    REPORT_MAX_BYTES,
} from './repair-report'

const ID = '7'.repeat(26)
const AMOUNT = '-9007199254740991'
// The longest JSON of one character
const LONG = '\u0001'.repeat(5000)

const drifts = {
    balances: {
        account: ID,
        period: '2030-05',
        storedDebit: AMOUNT,
        storedCredit: AMOUNT,
        ledgerDebit: AMOUNT,
        ledgerCredit: AMOUNT,
        storedMonthStart: LONG,
    },
    totals: {
        account: ID,
        storedDebit: AMOUNT,
        storedCredit: AMOUNT,
        ledgerDebit: AMOUNT,
        ledgerCredit: AMOUNT,
    },
    entries: {
        entry: ID,
        number: LONG,
        status: 'posted',
        total: AMOUNT,
        debits: AMOUNT,
        credits: AMOUNT,
    },
    lines: {
        line: ID,
        entry: ID,
        entryStatus: 'posted',
        posted: false,
        date: LONG,
        entryDate: LONG,
    },
}

const many = <T>(row: T) => Array.from({ length: LISTED }, () => row)

function fullDrifts() {
    return {
        balances: many(drifts.balances),
        totals: many(drifts.totals),
        entries: many(drifts.entries),
        lines: many(drifts.lines),
        counts: { balances: 7000, totals: 7000, entries: 7000, lines: 7000 },
    }
}

describe('the report of a rebuild', () => {
    it('lists at most 100 of each kind and counts all', () => {
        const report = addDrifts(addDrifts(emptyReport(), fullDrifts()), fullDrifts())
        expect([
            report.balances.length,
            report.totals.length,
            report.entries.length,
            report.lines.length,
        ]).toEqual([100, 100, 100, 100])
        expect(report.counts).toEqual({
            balances: 14_000,
            totals: 14_000,
            entries: 14_000,
            lines: 14_000,
        })
    })

    it('keeps the counts of a kind that has no new drift', () => {
        const report = addDrifts(addDrifts(emptyReport(), fullDrifts()), noDrifts())
        expect(report.counts.entries).toBe(7000)
    })

    it('stays below the limit of its field in the worst case', () => {
        let report = addDrifts(emptyReport(), fullDrifts())
        for (let n = 0; n < 2 * LISTED; n++) {
            // A message is a fixed text of Books, so the longest one counts
            const message = repairFailedMessage(REPAIR_TOTALS, 'other')
            report = addFailure(report, { period: '2030-05', message })
        }
        expect(report.failures.length).toBe(LISTED)
        expect(report.failureCount).toBe(2 * LISTED)
        const bytes = new TextEncoder().encode(JSON.stringify(report)).length
        expect(bytes).toBeLessThan(REPORT_MAX_BYTES)
    })

    it('keeps the reason of the whole run after 100 months that failed', () => {
        let report = emptyReport()
        for (let n = 0; n < LISTED; n++) {
            report = addFailure(report, { period: '2030-05', message: 'month' })
        }
        report = addFailure(report, { period: '', message: 'run' })

        expect(report.failures).toHaveLength(LISTED)
        expect(report.failures.at(-1)).toEqual({ period: '', message: 'run' })
        expect(report.failureCount).toBe(LISTED + 1)
    })
})

describe('the cause of a step that failed', () => {
    it.each([
        ['time', { code: 'hook_timeout', message: 'the transaction passed its limit' }],
        ['overflow', { code: 'storage', message: 'integer overflow (SQLite code 1)' }],
        ['overflow', { message: 'CHECK constraint failed: ck_books_account_balances_debit_total' }],
        ['overflow', { message: 'CHECK constraint failed: ck_books_account_totals_credit_total' }],
        ['other', { message: 'CHECK constraint failed: ck_books_repair_runs_report' }],
        ['other', { message: 'UNIQUE constraint failed: books_account_totals.id' }],
        ['other', { message: 'FOREIGN KEY constraint failed' }],
    ])('is %s for %j', (cause, error) => {
        expect(causeOf(error)).toBe(cause)
    })
})

describe('the log of a month', () => {
    it('has the counts and at most 10 entries, with no amount', () => {
        const entries = Array.from({ length: 12 }, (_, n) => ({
            ...drifts.entries,
            entry: String(n),
        }))
        const counts = { balances: 3, totals: 0, entries: 40, lines: 2 }

        expect(logOf({ ...noDrifts(), entries, counts })).toEqual({
            entryCount: 40,
            lineCount: 2,
            entries: ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'],
        })
    })

    it('is nothing when no entry and no line is wrong', () => {
        const counts = { balances: 3, totals: 1, entries: 0, lines: 0 }
        expect(logOf({ ...noDrifts(), counts })).toBeNull()
    })
})

describe('the time of one run of a job', () => {
    // A job has 30 s, and a step can start at the end of the run time
    it('is at most 8 s, whatever the setting says', () => {
        expect([jobRunMsOf(0), jobRunMsOf(5000), jobRunMsOf(60_000), jobRunMsOf('25000')]).toEqual([
            0, 5000, 8000, 8000,
        ])
    })
})
