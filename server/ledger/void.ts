// The void of a posted entry: a reversal in its own period and with its own number takes its amounts out again. One
// transaction of the caller: the checks, the reversal, the sums of the accounts, the state of the entry and its entry
// of the log

import { newId, type Rec, reject, type Tx } from 'ferrobase:server'
import * as messages from '@tinycld/books/shared/messages'
import { auditEvent, type viaOf } from '@tinycld/core/server/audit'
import { noAccess, requireBookWrite } from '../access/level'
import { applyToBalances } from './balances'
import { requireOpenPeriod } from './close'
import { entryLabel, entryName, entryNouns } from './entry-name'
import { idPrefix } from './id-prefix'
import { mirrorLines, reversalOf, voidReversalOf } from './sql'
import { voidSteps } from './steps'

const ENTRIES = 'books/journal_entries'

type Entry = Rec<'books/journal_entries'>

export interface VoidInput {
    entry: string
    /** Null for a job, whose caller is not asked for a right */
    actor: string | null
    now: number
    via: ReturnType<typeof viaOf>
}

export interface VoidResult {
    reversal: string
    number: string
}

/**
 * The void of an entry that the caller proved to be posted. It does not ask who the caller is: `voidEntry`, the post of
 * a correction and the void of a document do.
 */
export async function voidPosted(
    tx: Tx,
    target: Entry,
    { actor, now, via }: Omit<VoidInput, 'entry'>
): Promise<VoidResult> {
    const { book, date: day, doc_type: docType } = target
    const name = entryName(target)
    if (target.origin === 'void_reversal') {
        throw reject('void_of_void', messages.voidOfVoidMessage(name))
    }
    const reversed = await reversalOf(tx, target.id)
    if (reversed !== undefined) {
        throw reject('void_reversed', messages.voidReversedMessage(name, reversed.number))
    }
    for (const step of voidSteps) await step(tx, { entry: target.id, actor })
    const override = await requireOpenPeriod(tx, { book, day, actor, now })

    const number = target.number ?? ''
    const currency = target.currency ?? ''
    const reversal = newId()
    await tx.create(
        ENTRIES,
        {
            id: reversal,
            book,
            date: day,
            status: 'posted',
            doc_type: docType,
            origin: 'void_reversal',
            reverses: target.id,
            reversal_key: target.id,
            number,
            sequence: target.sequence,
            total: target.total,
            currency,
            card_payment: target.card_payment,
            memo: `Void of ${number}`,
            created_by: actor,
            posted_by: actor,
            posted_at: now,
            close_override: override,
            revision: 1,
        },
        { record: false }
    )
    await mirrorLines(tx, { source: target.id, reversal, day, prefix: idPrefix(newId()) })
    await applyToBalances(tx, { entry: reversal, book, day, currency })
    // A record write, so the hooks of the entry run. The guard of the drafts passes this change alone. The keys go, so
    // the number and the reversal are free for another entry
    const revision = target.revision ?? 0
    await tx.update(
        ENTRIES,
        target.id,
        {
            status: 'void',
            voided_at: now,
            voided_by: actor,
            number_key: null,
            reversal_key: null,
            opening_key: null,
            seen: revision,
            revision: revision + 1,
        },
        { record: false }
    )
    await auditEvent(tx, {
        key: null,
        verb: 'voided',
        resourceType: ENTRIES,
        resourceId: target.id,
        label: entryLabel(target),
        actor,
        via,
        // The history of a record finds its book here
        metadata: { book, reversal },
    })
    return { reversal, number }
}

export async function voidEntry(tx: Tx, input: VoidInput): Promise<VoidResult> {
    const entry = await tx.get(ENTRIES, input.entry)
    // An entry that is not there gives the answer of a book that the caller cannot read
    if (entry === null) throw noAccess()
    if (input.actor !== null) {
        await requireBookWrite({ user: { id: input.actor }, admin: { db: tx } }, entry.book)
    }
    // A void entry changes no more, so a second call, also after a lost answer, gives the first answer
    if (entry.status === 'void') {
        const first = await voidReversalOf(tx, { entry: entry.id, book: entry.book })
        if (first === undefined) throw new Error('books found no reversal of a void entry')
        return { reversal: first.id, number: first.number }
    }
    const name = entryName(entry)
    if (entry.status !== 'posted') {
        throw reject('entry_not_posted', messages.entryCannotMessage(name, entry.status, 'void'))
    }
    if (entry.origin === 'document') {
        const noun = entryNouns(entry.doc_type).noun.toLowerCase()
        throw reject('void_document', messages.voidDocumentMessage(name, noun))
    }
    return voidPosted(tx, entry, input)
}
