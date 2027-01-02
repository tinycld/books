// The rebuild of the balances of one book: a run in `books/repair_runs`, which a client reads live, and a job that does
// one month in each transaction. It repairs only the derived rows: the month rows and the totals. It reports each entry
// and line that is wrong, and changes none
//
// A job runs at least one time, and a stop of the server or a limit can end it. So the row holds where the run is, and
// each transaction reads it first. A run that has no step for `STALE_MS` is stopped: a person can start a new one, and
// no run stays "running" for ever

import { type AdminDb, jobs, log, newId, type Rec, reject, type Tx } from 'ferrobase:server'
import * as messages from '@tinycld/books/shared/messages'
import {
    addDrifts,
    addFailure,
    type BookDrifts,
    causeOf,
    emptyReport,
    logOf,
    type RepairReport,
} from '@tinycld/books/shared/repair-report'
import { requireBook } from '../access/level'
import { idPrefix } from './id-prefix'
import {
    nextMonth,
    removeStrayMonths,
    removeStrayTotals,
    staleRuns,
    writeMonths,
    writeTotals,
} from './sql'
import { verifyMonth, verifyTotals } from './verify'

export const REPAIR = 'books.repair'
const RUNS = 'books/repair_runs'
/** Far above the longest pause between two tries of a job, which is below 3 minutes */
const STALE_MS = 15 * 60_000
const PAGE = 100
/** The runs that a book keeps, the new one included */
const KEPT_RUNS = 20

type Run = Rec<'books/repair_runs'>
type Reported = Pick<Run, 'id' | 'report'>

const ACTIVE = { state: { _in: ['waiting', 'running'] as Run['state'][] } }

// A row that is not of `startRepair`, as of a seed, can miss a part of its report
const reportOf = (run: Pick<Run, 'report'>): RepairReport => ({
    ...emptyReport(),
    ...(run.report as Partial<RepairReport> | null),
})

const isStale = (run: Pick<Run, 'beat_at'>, now: number) => now - (run.beat_at ?? 0) > STALE_MS

const isActive = (run: Run) => run.state === 'waiting' || run.state === 'running'

const hasDrifts = ({ counts }: BookDrifts) => Object.values(counts).some(count => count > 0)

/** Ends a run with the reason that a person reads. */
async function end(tx: Tx, run: Reported, message: string, now: number) {
    const report = addFailure(reportOf(run), { period: '', message })
    await tx.update(RUNS, run.id, { state: 'failed', finished_at: now, beat_at: now, report })
}

/** For the regular check: each run that has no step for a long time is stopped. */
export async function endStaleRuns(tx: Tx, now: number) {
    while (true) {
        // A run that ends leaves the list, so each turn reads the next ones
        const found = await staleRuns(tx, now - STALE_MS, PAGE)
        for (const { id } of found) {
            const run = await tx.get(RUNS, id, { fields: ['report'] })
            if (run !== null) await end(tx, run, messages.REPAIR_STOPPED, now)
        }
        if (found.length < PAGE) return
    }
}

/** Ends a run that no job goes on with. */
export async function stopRun(tx: Tx, id: string) {
    const run = await tx.get(RUNS, id)
    if (run !== null && isActive(run)) await end(tx, run, messages.REPAIR_STOPPED, Date.now())
}

/** Removes the oldest runs of a book, so that one new run makes at most `KEPT_RUNS`. */
async function removeOldRuns(tx: Tx, book: string) {
    const runs = await tx.find(RUNS, {
        where: { book: { _eq: book } },
        orderBy: [{ field: 'started_at', direction: 'desc' }],
        fields: ['state'],
        limit: PAGE,
    })
    for (const { id } of runs.slice(KEPT_RUNS - 1)) await tx.delete(RUNS, id)
}

/** The run of the book that is in work, or a new one with its job. In the transaction of the caller. */
export async function startRepair(
    tx: Tx,
    { book, actor, now }: { book: string; actor: string; now: number }
) {
    await requireBook({ user: { id: actor }, admin: { db: tx } }, book, 'admin', () =>
        reject('rebuild_admin', messages.REBUILD_ADMIN)
    )
    const active = await tx.find(RUNS, {
        where: { book: { _eq: book }, ...ACTIVE },
        orderBy: [{ field: 'started_at', direction: 'desc' }],
        fields: ['beat_at', 'report'],
        limit: PAGE,
    })
    const inWork = active.find(run => !isStale(run, now))
    if (inWork !== undefined) return { run: inWork.id }
    for (const run of active) await end(tx, run, messages.REPAIR_STOPPED, now)
    await removeOldRuns(tx, book)

    const run = newId()
    await tx.create(
        RUNS,
        {
            id: run,
            book,
            state: 'waiting',
            started_by: actor,
            started_at: now,
            beat_at: now,
            report: emptyReport(),
        },
        { record: false }
    )
    await jobs.enqueue(REPAIR, { run }, { key: `repair-${run}` })
    return { run }
}

/** The run, when it has work. A run of an archived book ends here: such a book is read-only. */
async function activeRun(tx: Tx, id: string) {
    const run = await tx.get(RUNS, id)
    if (run === null || !isActive(run)) return null
    const book = await tx.get('books/books', run.book, { fields: ['archived'] })
    if (book?.archived !== true) return run
    await end(tx, run, messages.REPAIR_ARCHIVED, Date.now())
    return null
}

async function currencyOf(tx: Tx, book: string) {
    const [settings] = await tx.find('books/settings', {
        where: { book: { _eq: book } },
        fields: ['currency'],
        limit: 1,
    })
    return settings?.currency ?? ''
}

async function repairMonth(tx: Tx, id: string, period: string) {
    const run = await activeRun(tx, id)
    if (run === null || (run.next_period ?? '') >= period) return
    const { book } = run
    const drifts = await verifyMonth(tx, book, period)
    await removeStrayMonths(tx, book, period)
    const currency = await currencyOf(tx, book)
    await writeMonths(tx, { book, period, currency, prefix: idPrefix(newId()) })
    const wrong = logOf(drifts)
    if (wrong !== null) {
        log.error('books.repair', 'entries or lines that a rebuild cannot repair', {
            book,
            period,
            ...wrong,
        })
    }
    await tx.update(RUNS, id, {
        state: 'running',
        next_period: period,
        beat_at: Date.now(),
        fixed: (run.fixed ?? 0) + drifts.counts.balances,
        // The whole report goes to each reader of the row, so a step with nothing new does not write it
        ...(hasDrifts(drifts) ? { report: addDrifts(reportOf(run), drifts) } : {}),
    })
}

/**
 * The last step: the totals, from the month rows, and the end of the run. A month that failed keeps its old month rows,
 * so the totals from them could be wrong where they are right now: they are only checked
 */
async function repairTotals(tx: Tx, id: string) {
    const run = await activeRun(tx, id)
    if (run === null) return
    const { book } = run
    const drifts = await verifyTotals(tx, book)
    let report = addDrifts(reportOf(run), drifts)
    const isKept = report.failureCount > 0
    if (isKept) {
        report = addFailure(report, { period: '', message: messages.REPAIR_TOTALS_KEPT })
    } else {
        await removeStrayTotals(tx, book)
        const currency = await currencyOf(tx, book)
        await writeTotals(tx, { book, currency, prefix: idPrefix(newId()) })
    }
    const now = Date.now()
    await tx.update(RUNS, id, {
        state: isKept ? 'failed' : 'done',
        finished_at: now,
        beat_at: now,
        fixed: (run.fixed ?? 0) + (isKept ? 0 : (drifts.counts?.totals ?? 0)),
        report,
    })
}

/** A step that failed: the run says why, and goes on after it. `period` is null for the totals. */
async function recordFailure(
    tx: Tx,
    id: string,
    period: string | null,
    cause: messages.RepairCause
) {
    const run = await activeRun(tx, id)
    if (run === null) return
    const now = Date.now()
    const what = period ?? messages.REPAIR_TOTALS
    const failure = { period: period ?? '', message: messages.repairFailedMessage(what, cause) }
    const report = addFailure(reportOf(run), failure)
    const ends = period === null
    await tx.update(RUNS, id, {
        state: ends ? 'failed' : 'running',
        beat_at: now,
        report,
        ...(ends ? { finished_at: now } : { next_period: period }),
    })
}

/** One step in its own transaction: a month, or the totals when `period` is null. */
async function step(db: AdminDb, id: string, period: string | null) {
    const key = `repair-${id}-${period ?? 'totals'}`
    const work = db.transaction(
        tx => (period === null ? repairTotals(tx, id) : repairMonth(tx, id, period)),
        { key }
    )
    await work.catch(async (error: { code?: string; message?: string }) => {
        log.error('books.repair', 'a step of a rebuild failed', {
            run: id,
            period: period ?? '',
            reason: String(error.message),
        })
        const record = (tx: Tx) => recordFailure(tx, id, period, causeOf(error))
        await db.transaction(record, { key: `${key}-failed` })
    })
}

/** The month of the next step, or nothing when the run has no work. A date that is no date ends the run here. */
async function nextStep(tx: Tx, id: string) {
    const run = await tx.get(RUNS, id)
    if (run === null || !isActive(run)) return null
    const after = run.next_period ?? ''
    const period = await nextMonth(tx, run.book, after)
    // Such a date, from a write to the file, gives its month again, with no end
    if (period === null || period > after) return { period }
    log.error('books.repair', 'a date of a book is not a date', { book: run.book, period: after })
    await end(tx, run, messages.repairStuckMessage(after), Date.now())
    return null
}

/**
 * Does the steps of a run for `runMs` milliseconds and at least one step. True when the run has more to do.
 */
export async function runRepair(db: AdminDb, id: string, runMs: number): Promise<boolean> {
    const stopAt = Date.now() + runMs
    while (true) {
        // It reads the row each time, so a job that runs again asks the row of now
        const next = await db.transaction(tx => nextStep(tx, id))
        if (next === null) return false
        await step(db, id, next.period)
        if (next.period === null) return false
        if (Date.now() >= stopAt) return true
    }
}
