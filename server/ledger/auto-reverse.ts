// The sweep that posts the reversal of each entry whose auto-reverse day has come. The reversal has that day, and not
// the day of the sweep, so a late run changes no balance. Nobody asks for it: the right of the person who posted the
// entry is not asked again

import { type AdminDb, log, newId } from 'ferrobase:server'
import { reverseEntry } from './reverse'
import { type Due, dueReversals, isDue } from './sql'

/** The entries of one read. */
const PAGE = 200
/** Half of the 10 s that one run has. */
const RUN_BUDGET_MS = 5_000

/** A day in UTC: the days of Books are text with no zone. */
const dayOf = (now: number) => new Date(now).toISOString().slice(0, 10)

/** One transaction for each entry, so a refusal of one takes nothing of another back. */
async function reverseOne(db: AdminDb, { id, on }: Due, today: string) {
    const post = db.transaction(
        async tx => {
            // A void, a reversal or an archive since the read of the page stops it
            if (!(await isDue(tx, today, id))) return
            await reverseEntry(tx, {
                entry: id,
                newId: newId(),
                date: on,
                origin: 'auto_reversal',
                actor: null,
                now: Date.now(),
                via: null,
            })
        },
        // A run that starts again does not ask for an entry that it did
        { key: `auto-reverse-${id}` }
    )
    await post.catch((error: { code?: string; message?: string }) => {
        // The entry stays due, and the next run asks again: a person sees why in the log
        const write = error.code === 'rejected' ? log.warn : log.error
        write('books.auto-reverse', 'an automatic reversal was refused', {
            entry: id,
            reason: String(error.message),
        })
    })
}

/** Goes through the due entries after `after`. It gives where the next run goes on, or null at the end. */
export async function sweep(db: AdminDb, after: Due): Promise<Due | null> {
    const today = dayOf(Date.now())
    const end = Date.now() + RUN_BUDGET_MS
    let last = after
    while (true) {
        const due = await db.transaction(tx => dueReversals(tx, today, last, PAGE))
        for (const entry of due) {
            await reverseOne(db, entry, today)
            last = entry
            if (Date.now() >= end) return last
        }
        if (due.length < PAGE) return null
    }
}
