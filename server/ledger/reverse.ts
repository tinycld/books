// The reversal of a posted entry on a day that the caller names, under a new number. A person asks for one, or the sweep
// writes the automatic one. The entry that it reverses does not change

import { newId, type Rec, reject, type Tx } from 'ferrobase:server'
import * as messages from '@tinycld/books/shared/messages'
import { auditEvent, type viaOf } from '@tinycld/core/server/audit'
import { noAccess, requireBookWrite } from '../access/level'
import { allocateNumber } from '../access/sequences'
import { applyToBalances } from './balances'
import { requireOpenPeriod } from './close'
import { entryLabel, entryName, entryNouns } from './entry-name'
import { idPrefix } from './id-prefix'
import { mirrorLines, reversalOf } from './sql'
import { checkDate } from './validate'

const ENTRIES = 'books/journal_entries'

type Entry = Rec<'books/journal_entries'>

export interface ReverseInput {
    entry: string
    /** The id of the reversal, from the caller: a second call after a lost answer names it again */
    newId: string
    date: string
    memo?: string
    origin: 'reversal' | 'auto_reversal'
    /** Null for the sweep: no override opens a closed period for it */
    actor: string | null
    now: number
    via: ReturnType<typeof viaOf>
}

export interface ReverseResult {
    reversal: string
    sequence: number
    number: string
}

const refuse = (message: string, field?: string) =>
    reject('reverse_target', message, field === undefined ? {} : { field })

/** What a reversal asks of the entry that it reverses. */
async function checkTarget(tx: Tx, target: Entry, day: string) {
    const name = entryName(target)
    if (target.status !== 'posted') {
        throw refuse(messages.reverseNotPostedMessage(name, target.status))
    }
    if (target.origin === 'void_reversal') throw refuse(messages.reverseVoidMessage(name))
    // A transfer is corrected by Edit or Void: a reversal would leave it posted beside its mirror
    if (target.doc_type === 'transfer') throw refuse(messages.REVERSE_TRANSFER)
    if (day < target.date) throw refuse(messages.reverseBeforeMessage(target.date), 'date')
    const other = await reversalOf(tx, target.id)
    if (other !== undefined) throw refuse(messages.alreadyReversedMessage(name, other.number))
}

export async function reverseEntry(tx: Tx, input: ReverseInput): Promise<ReverseResult> {
    const { date: day, origin, actor, now, via } = input
    const target = await tx.get(ENTRIES, input.entry)
    if (target === null) throw noAccess()
    if (actor !== null) {
        await requireBookWrite({ user: { id: actor }, admin: { db: tx } }, target.book)
    }
    const made = await tx.get(ENTRIES, input.newId)
    if (made !== null) {
        if (made.reverses !== target.id || made.origin !== origin) {
            throw reject('conflict', messages.REVERSAL_CONFLICT)
        }
        // Someone voided it since: the first answer would say that it is there
        if (made.status === 'void') throw reject('conflict_revision', messages.ENTRY_CONFLICT)
        return { reversal: made.id, sequence: made.sequence ?? 0, number: made.number ?? '' }
    }
    const { book, doc_type: docType } = target
    if (target.origin === 'document') {
        const noun = entryNouns(docType).noun.toLowerCase()
        throw refuse(messages.documentEntryMessage(entryName(target), noun))
    }
    checkDate(day)
    const override = await requireOpenPeriod(tx, { book, day, actor, now })
    await checkTarget(tx, target, day)

    const { sequence, number } = await allocateNumber(tx, book, docType)
    const currency = target.currency ?? ''
    const automatic = origin === 'auto_reversal'
    const memo = automatic
        ? `Automatic reversal of ${target.number}`
        : (input.memo ?? `Reversal of ${target.number}`)
    await tx.create(
        ENTRIES,
        {
            id: input.newId,
            book,
            date: day,
            status: 'posted',
            doc_type: docType,
            origin,
            reverses: target.id,
            reversal_key: target.id,
            number,
            sequence,
            number_key: sequence,
            total: target.total,
            currency,
            card_payment: target.card_payment,
            memo,
            created_by: actor,
            posted_by: actor,
            posted_at: now,
            close_override: override,
            revision: 1,
        },
        { record: false }
    )
    const prefix = idPrefix(newId())
    await mirrorLines(tx, { source: target.id, reversal: input.newId, day, prefix })
    await applyToBalances(tx, { entry: input.newId, book, day, currency })
    await auditEvent(tx, {
        key: null,
        verb: 'created',
        resourceType: ENTRIES,
        resourceId: input.newId,
        label: entryLabel({ doc_type: docType, date: day, number }),
        actor,
        via,
        metadata: {
            book,
            origin,
            reverses: target.id,
            reverses_label: entryLabel(target),
            ...(automatic && { auto_reverse_on: day }),
        },
    })
    return { reversal: input.newId, sequence, number }
}
