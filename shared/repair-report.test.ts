// The report of a rebuild: what it lists, what it counts and how large it can be

import { describe, expect, it } from 'vitest'
import { REPAIR_TOTALS, repairFailedMessage } from './messages'
import {
    addDrifts,
    addFailure,
    emptyReport,
    LISTED,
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
        const report = addDrifts(addDrifts(emptyReport(1), fullDrifts(), 2), fullDrifts(), 3)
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
        expect(report.beatAt).toBe(3)
    })

    it('keeps the counts of a kind that has no new drift', () => {
        const report = addDrifts(addDrifts(emptyReport(1), fullDrifts(), 2), noDrifts(), 3)
        expect(report.counts.entries).toBe(7000)
    })

    it('stays below the limit of its field in the worst case', () => {
        let report = addDrifts(emptyReport(1), fullDrifts(), 2)
        for (let n = 0; n < 2 * LISTED; n++) {
            // A message is a fixed text of Books, so the longest one counts
            const message = repairFailedMessage(REPAIR_TOTALS, 'other')
            report = addFailure(report, { period: '2030-05', message }, 3)
        }
        expect(report.failures.length).toBe(LISTED)
        expect(report.failureCount).toBe(2 * LISTED)
        const bytes = new TextEncoder().encode(JSON.stringify(report)).length
        expect(bytes).toBeLessThan(REPORT_MAX_BYTES)
    })
})
