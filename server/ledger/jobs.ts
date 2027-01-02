// The jobs of the ledger, and the check of a close date that the sweep needs

import { config, cron, hooks, jobs, reject, type Tx } from 'ferrobase:server'
import { pendingAutoReversalMessage } from '@tinycld/books/shared/messages'
import { jobRunMsOf } from '@tinycld/books/shared/repair-report'
import { z } from 'zod'
import { sweep } from './auto-reverse'
import { entryName } from './entry-name'
import { endStaleRuns, REPAIR, runRepair, stopRun } from './repair'
import { pendingBefore } from './sql'

const AUTO_REVERSE = 'books.auto-reverse'
const REPAIR_STALE = 'books.repair-stale'
const REPAIR_ATTEMPTS = 5
const FROM_START = { id: '', on: '' }

const cursor = z.object({ id: z.string(), on: z.string() })
const repairPayload = z.object({ run: z.string() })

// 5,000 by default: half of the 10 s that one run of a job has
const runMs = () => jobRunMsOf(config.get('jobRunMs'))

// One run at a time: two runs would ask for the same entries
jobs.define(
    AUTO_REVERSE,
    async ({ payload, db }) => {
        const next = await sweep(db, cursor.parse(payload), runMs())
        if (next !== null) await jobs.enqueue(AUTO_REVERSE, next, { key: `${AUTO_REVERSE}.next` })
    },
    { concurrency: 1 }
)
// A run that a stop of the server missed runs one time
cron.schedule(AUTO_REVERSE, '0 * * * *', AUTO_REVERSE, { payload: FROM_START })

// One run at a time: two runs of one rebuild would do the same month
jobs.define(
    REPAIR,
    async ({ payload, db, job }) => {
        const { run } = repairPayload.parse(payload)
        try {
            if (await runRepair(db, run, runMs())) {
                await jobs.enqueue(REPAIR, { run }, { key: `repair-${run}` })
            }
        } catch (error) {
            // No job goes on after the last attempt, so the run ends now and not at the check for stopped runs
            if (job.attempt >= REPAIR_ATTEMPTS) await db.transaction(tx => stopRun(tx, run))
            throw error
        }
    },
    { concurrency: 1, attempts: REPAIR_ATTEMPTS }
)

jobs.define(REPAIR_STALE, async ({ db }) => {
    await db.transaction(tx => endStaleRuns(tx, Date.now()))
})
cron.schedule(REPAIR_STALE, '*/10 * * * *', REPAIR_STALE)

/** For the build hook of the package: a new build does not wait for the next hour. */
export const startAutoReverse = () => jobs.enqueue(AUTO_REVERSE, FROM_START)

// A close date over a reversal that waits would stop the sweep from ever posting it
hooks.before('books/settings', 'update', async ({ record, old, db }) => {
    const closeDate = record.close_date
    if (!closeDate || closeDate === old.close_date) return
    const waiting = await pendingBefore(db as Tx, record.book, closeDate)
    if (waiting === undefined) return
    const message = pendingAutoReversalMessage(entryName(waiting), waiting.on, closeDate)
    throw reject('close_pending_reversal', message, { field: 'close_date' })
})
