// The post of an entry. The rules give no user a status or a stamp, so it writes with full authority. One transaction:
// the checks, the number, the stamp of the lines, the sums of the accounts, the entry and its entry of the log

import { reject, type Tx } from 'ferrobase:server'
import * as messages from '@tinycld/books/shared/messages'
import { auditEvent, type viaOf } from '@tinycld/core/server/audit'
import { noAccess, requireBookWrite } from '../access/level'
import { allocateNumber } from '../access/sequences'
import { applyToBalances } from './balances'
import { requireOpenPeriod } from './close'
import { ensureAccount } from './ensure-account'
import { entryLabel, entryName } from './entry-name'
import { checkOpening, checkOpeningLines, openingKeyOf } from './opening'
import { stampLines } from './sql'
import { postSteps } from './steps'
import { checkTransfer } from './transfer'
import { checkAutoReverse, checkDate, checkLines, checkReplaced, type Entry } from './validate'
import { voidPosted } from './void'

const ENTRIES = 'books/journal_entries'

export interface PostInput {
    entry: string
    /** Null for a job, whose caller is not asked for a right */
    actor: string | null
    now: number
    /** The revision that the caller saw */
    revision?: number
    via: ReturnType<typeof viaOf>
}

export interface PostResult {
    sequence: number
    number: string
    total: number
    revision: number
}

/** The answer of a second call after a lost answer, or null. */
function answered(entry: Entry, revision: number | undefined): PostResult | null {
    if (revision === undefined || entry.status !== 'posted') return null
    if (entry.revision !== revision + 1) return null
    return {
        sequence: entry.sequence ?? 0,
        number: entry.number ?? '',
        total: entry.total ?? 0,
        revision: entry.revision,
    }
}

/** Voids the entry that a correction replaces. The result is its number. */
async function voidReplaced(tx: Tx, id: string, { actor, now, via }: PostInput) {
    const original = await tx.get(ENTRIES, id)
    if (original === null) throw reject('correct_target', messages.EDITED_MISSING)
    await voidPosted(tx, original, { actor, now, via })
    return { sequence: original.sequence ?? 0, number: original.number ?? '' }
}

export async function postEntry(tx: Tx, input: PostInput): Promise<PostResult> {
    const { actor, now, revision, via } = input
    const entry = await tx.get(ENTRIES, input.entry)
    // An entry that is not there gives the answer of a book that the caller cannot read
    if (entry === null) throw noAccess()
    if (actor !== null) {
        await requireBookWrite({ user: { id: actor }, admin: { db: tx } }, entry.book)
    }
    const first = answered(entry, revision)
    if (first !== null) return first
    const stored = entry.revision ?? 0
    const isStale = revision !== undefined && revision !== stored
    // A person who saw an older revision of an entry that is posted now gets the text of a stale save
    const isTaken = entry.status === 'posted' && isStale
    if (entry.status !== 'draft' && !isTaken) {
        const message = messages.entryCannotMessage(entryName(entry), entry.status, 'posted')
        throw reject('entry_not_draft', message)
    }
    if (isStale) throw reject('conflict_revision', messages.ENTRY_CONFLICT)

    const { book, doc_type: docType, date: day } = entry
    const currency = entry.currency ?? ''
    await checkOpening(tx, entry)
    checkDate(day)
    const override = await requireOpenPeriod(tx, { book, day, actor, now })
    await checkAutoReverse(tx, entry)
    const { lines, total, touchesProfitAndLoss } = await checkLines(tx, entry, currency)
    await checkOpeningLines(tx, entry)
    await checkTransfer(tx, entry)
    await checkReplaced(tx, entry)
    // A correction voids its original first, which frees the number that it takes
    const original = entry.replaces ? await voidReplaced(tx, entry.replaces, input) : null

    if (touchesProfitAndLoss) await ensureAccount(tx, book, 'retained_earnings')
    const { sequence, number } = original ?? (await allocateNumber(tx, book, docType))
    const cardPayment = entry.card_payment === true
    await stampLines(tx, entry.id, { day, currency, cardPayment, docType })
    await applyToBalances(tx, { entry: entry.id, book, day, currency })
    for (const step of postSteps) await step(tx, { entry: entry.id, actor })

    const next = stored + 1
    await tx.update(
        ENTRIES,
        entry.id,
        {
            status: 'posted',
            sequence,
            number,
            number_key: sequence,
            // A correction of the opening entry takes the key here, after the void of its original
            opening_key: openingKeyOf(entry),
            total,
            posted_at: now,
            posted_by: actor,
            close_override: override,
            seen: stored,
            revision: next,
        },
        { record: false }
    )
    await auditEvent(tx, {
        key: null,
        verb: 'posted',
        resourceType: ENTRIES,
        resourceId: entry.id,
        label: entryLabel({ doc_type: docType, date: day, number }),
        actor,
        via,
        // The history of a record finds its book here
        metadata: { book, total, lines, date: day },
    })
    return { sequence, number, total, revision: next }
}
