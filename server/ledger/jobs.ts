// The job of the ledger, and the check of a close date that the job needs

import { config, cron, hooks, jobs, reject, type Tx } from 'ferrobase:server'
import { pendingAutoReversalMessage } from '@tinycld/books/shared/messages'
import { z } from 'zod'
import { sweep } from './auto-reverse'
import { entryName } from './entry-name'
import { pendingBefore } from './sql'

const AUTO_REVERSE = 'books.auto-reverse'
const FROM_START = { id: '', on: '' }

const cursor = z.object({ id: z.string(), on: z.string() })

// One run at a time: two runs would ask for the same entries
jobs.define(
    AUTO_REVERSE,
    async ({ payload, db }) => {
        // 5,000 by default: half of the 10 s that one run has
        const next = await sweep(db, cursor.parse(payload), Number(config.get('autoReverseRunMs')))
        if (next !== null) await jobs.enqueue(AUTO_REVERSE, next, { key: `${AUTO_REVERSE}.next` })
    },
    { concurrency: 1 }
)
// A run that a stop of the server missed runs one time
cron.schedule(AUTO_REVERSE, '0 * * * *', AUTO_REVERSE, { payload: FROM_START })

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
