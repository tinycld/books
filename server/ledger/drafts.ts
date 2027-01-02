// The drafts of a document with lines. A client writes the document and its lines as records, in one write. The hooks
// check the write, restate the total, add one to the revision and write one entry of the log. The order of the hooks
// matters: a `beforeCommit` hook cannot write a collection whose hook had its turn. So the hook of the lines, which
// writes the document, comes before the hook of the document
//
// No server code of books writes a document or a line with `tx.as(user)`; only `seed.ts` of the tests does, to prove the
// checks. In a transaction with full authority, a `beforeCommit` hook gets the authority `full` also for such a write, so
// the live check of the right and the statement of the revision do not run. The checks of the draft run for each
// authority

import { type Change, hooks, reject, type Tx } from 'ferrobase:server'
import { dayProblem } from '@tinycld/books/shared/days'
import { brokenLimit, MAX_ENTRY_LINES } from '@tinycld/books/shared/field-limits'
import * as messages from '@tinycld/books/shared/messages'
import { MAX_LINE_AMOUNT } from '@tinycld/books/shared/money'
import { auditEvent, viaOf } from '@tinycld/core/server/audit'
import { noAccess, requireBook } from '../access/level'
import { entryLabel, entryName, entryNouns } from './entry-name'
import { checkLineParties, checkOneParty, type LineParent } from './line-parties'
import { checkOpening, openingKeyOf } from './opening'
import { type BookLink, checkLinks, MOST_IN_LIST, partsOf } from './scope'
import { draftSum, unmirrored, voidReversalOf } from './sql'

// A later kind of document adds its two collections to these unions
type Parent = 'books/journal_entries'
type Lines = 'books/journal_lines'
type LineChange = Change<Lines>
type StoredLine = NonNullable<LineChange['record']>

/** The owner's limits of the note of one save. */
const NOTED_LINES = 50
const NOTED_MEMO = 80
/** A longer text of the document is cut in the log, as core cuts it. */
const LOGGED_TEXT = 2000

interface LineValues {
    position: number
    account: string
    customer: string | null
    vendor: string | null
    debit: number
    credit: number
    memo: string
}

export interface LineNote extends LineValues {
    op: 'create' | 'update' | 'delete'
    old?: LineValues
}

const cut = (text: string, most: number) => [...text].slice(0, most).join('')
const fixed = (field: string) => reject('field_fixed', messages.FIELD_FIXED, { field })

function checkLimit(collection: 'journal_entries' | 'journal_lines', record: object) {
    const broken = brokenLimit(collection, record as Record<string, unknown>)
    if (broken !== null) throw reject('field_limit', broken.message, { field: broken.field })
}

/** The fields of the row that differ, by name. */
function changedFields(record: object, old: object) {
    const before = new Map(Object.entries(old))
    return Object.entries(record)
        .filter(([key, value]) => !key.startsWith('_') && before.get(key) !== value)
        .map(([key]) => key)
        .sort()
}

/** The fields that the void of a document writes. */
const VOID_FIELDS = new Set([
    'status',
    'voided_at',
    'voided_by',
    'number_key',
    'reversal_key',
    'opening_key',
    'seen',
    'revision',
])

/** The keys that a void takes from its entry: each is null after it. */
const VOID_KEYS = ['number_key', 'reversal_key', 'opening_key']

function isVoidWrite(
    authority: string,
    was: string,
    record: { status: string },
    changed: readonly string[]
) {
    if (authority === 'user' || was !== 'posted' || record.status !== 'void') return false
    const values = new Map(Object.entries(record))
    if (VOID_KEYS.some(key => values.get(key) !== null)) return false
    return changed.every(field => VOID_FIELDS.has(field))
}

function verbOf(old: object | null, record: object | null) {
    if (old === null) return 'created'
    return record === null ? 'deleted' : 'updated'
}

export interface Draft {
    parent: Parent
    lines: Lines
    /** The field of a line that names the document */
    link: 'entry'
    maxLines: number
    /** The fields of the document that the log compares */
    editable: readonly ('date' | 'memo' | 'auto_reverse_on')[]
    /** The fields of the document, other than its book, that a draft keeps */
    fixedFields: readonly ('doc_type' | 'origin' | 'replaces')[]
    /** What the log says of one changed line, or null when no value that it names changed */
    noteOf(change: LineChange): LineNote | null
    /** The values of the document from one read of its lines, and their number */
    restate(db: Tx, parent: string): Promise<{ count: number; values: { total: number } }>
    /** The links of a line to a row of its own book */
    links: readonly BookLink[]
    /**
     * A check of one line that reads no row. It runs in the one `before` hook of the lines: each more hook costs time
     * for each line of a write
     */
    checkLine?(line: {
        debit: number
        credit: number
        customer?: string | null
        vendor?: string | null
    }): void
    /** The checks of all lines of a write that need a read, after the checks of the right and of the links */
    checkLines?(
        db: Tx,
        parents: readonly LineParent[],
        changes: readonly LineChange[]
    ): Promise<void>
    messages: {
        conflict: string
        posted(name: string, fields: string): string
        void(name: string): string
        postedKept(name: string): string
        voidKept(name: string): string
        linesOfPosted(name: string): string
        linesOfVoid(name: string): string
        move: string
        tooMany(most: number): string
    }
}

/** The hooks of one kind of document and its lines. */
export function bindDraft(draft: Draft): void {
    const { parent, lines, link, messages: says } = draft

    // For each authority: a record write changes no posted and no void document, because it leaves the sums of the
    // accounts as they are. A post starts from a draft. A function that changes a posted document must change the sums
    // with it. The one change that passes is that of a void, and the journal asks for its reversal before the commit
    hooks.before(parent, 'update', ({ record, old, authority }) => {
        if (old.status === 'draft' && record.status === 'void') {
            const message = messages.entryCannotMessage(entryName(old), old.status, record.status)
            throw reject('entry_not_posted', message)
        }
        if (old.status !== 'draft') {
            const changed = changedFields(record, old)
            if (changed.length === 0 || isVoidWrite(authority, old.status, record, changed)) return
            const name = entryName(old)
            // The statement of the writer is no field of the person
            const named = changed.filter(field => field !== 'seen')
            const fields = (named.length ? named : changed).join(', ')
            const message = old.status === 'void' ? says.void(name) : says.posted(name, fields)
            throw reject('entry_fixed', message)
        }
        if (authority !== 'user') return
        // The writer states the revision that it saw. The stored statement is one behind it, so also a write with no
        // statement fails here
        if (record.seen !== old.revision) throw reject('conflict_revision', says.conflict)
        if (record.book !== old.book) throw fixed('book')
    })

    // The lines would go by cascade, with no hook. An entry blocks the delete of its book, so a book goes only with none
    hooks.before(parent, 'delete', ({ record }) => {
        if (record.status === 'draft') return
        const name = entryName(record)
        const message = record.status === 'void' ? says.voidKept(name) : says.postedKept(name)
        throw reject('entry_fixed', message)
    })

    const checkLine = (record: Parameters<NonNullable<Draft['checkLine']>>[0]) => {
        for (const field of ['debit', 'credit'] as const) {
            const amount = record[field]
            if (Number.isInteger(amount) && amount >= 0 && amount <= MAX_LINE_AMOUNT) continue
            throw reject('line_amount', messages.LINE_AMOUNT, { field })
        }
        checkLimit('journal_lines', record)
        draft.checkLine?.(record)
    }
    hooks.before(lines, 'create', ({ record }) => checkLine(record))
    hooks.before(lines, 'update', ({ record, old }) => {
        if (record[link] !== old[link]) throw reject('line_fixed', says.move, { field: link })
        if (record.book !== old.book) throw fixed('book')
        checkLine(record)
    })

    // One run for all lines of a write, so that its cost is one time for each book and each document
    hooks.beforeCommit(lines, async ({ changes, user, authority, db }) => {
        const ofParent = new Map<string, LineChange[]>()
        for (const change of changes) {
            // A delete and a new insert of one id are one change, and no `before` hook of an update runs
            const { old, record } = change
            if (old !== null && record !== null) {
                if (record[link] !== old[link]) {
                    throw reject('line_fixed', says.move, { field: link })
                }
                if (record.book !== old.book) throw fixed('book')
            }
            const line = change.record ?? change.old
            if (line === null) continue
            const group = ofParent.get(line[link])
            if (group) group.push(change)
            else ofParent.set(line[link], [change])
        }
        // A document that is gone takes its lines with it
        const found = partsOf([...ofParent.keys()]).map(part =>
            db.find(parent, {
                where: { id: { _in: part } },
                fields: [
                    'book',
                    'status',
                    'revision',
                    'seen',
                    'doc_type',
                    'number',
                    'total',
                    'replaces',
                ],
                limit: MOST_IN_LIST,
            })
        )
        const parents = (await Promise.all(found)).flat()

        if (authority === 'user') {
            if (user === null) throw noAccess()
            for (const book of new Set(parents.map(row => row.book))) {
                await requireBook({ user, admin: { db } }, book, 'write')
            }
        }

        // For each authority: only a post and a void change the lines of a posted entry, and they use SQL
        for (const row of parents) {
            if (row.status === 'draft') continue
            const name = entryName(row)
            const message =
                row.status === 'void' ? says.linesOfVoid(name) : says.linesOfPosted(name)
            throw reject('line_fixed', message)
        }
        // The write stated the document: its hook took the statement of this revision
        if (authority === 'user' && parents.some(row => row.seen !== row.revision)) {
            throw reject('conflict_revision', says.conflict)
        }

        const live: StoredLine[] = changes.flatMap(({ record }) => (record ? [record] : []))
        await checkLinks(db, live, draft.links)
        await draft.checkLines?.(db, parents, changes)

        for (const row of parents) {
            const { count, values } = await draft.restate(db, row.id)
            if (count > draft.maxLines) throw reject('post_lines', says.tooMany(draft.maxLines))
            // A write of no person has no revision to step and no log
            if (user === null) {
                if (values.total !== row.total) {
                    await db.update(parent, row.id, values, { record: false })
                }
                continue
            }
            const notes = (ofParent.get(row.id) ?? [])
                .flatMap(change => draft.noteOf(change) ?? [])
                .sort((a, b) => a.position - b.position)
            const lines_note = notes.length
                ? {
                      lines: notes.slice(0, NOTED_LINES),
                      others: Math.max(0, notes.length - NOTED_LINES),
                  }
                : null
            await db.update(parent, row.id, { ...values, lines_note }, { record: false })
        }
    })

    // One save of a person is one step of the revision and one entry of the log, also a save by server code that has a
    // person
    hooks.beforeCommit(parent, async ({ changes, user, authority, db }) => {
        // A delete and a new insert of one id are one change, and no `before` hook of an update runs
        const kept =
            authority === 'user' ? (['book', ...draft.fixedFields] as const) : ['book' as const]
        for (const { record, old } of changes) {
            if (record === null || old === null) continue
            for (const field of kept) {
                if (record[field] !== old[field]) throw fixed(field)
            }
        }
        if (user === null) return
        for (const { id, record, old } of changes) {
            const row = record ?? old
            if (row === null || (record !== null && record.status !== 'draft')) continue
            const note = record?.lines_note ?? null
            if (record !== null) {
                const revision = old === null ? 1 : old.revision + 1
                await db.update(parent, id, { revision, lines_note: null }, { record: false })
            }
            const fields = draft.editable.flatMap(field => {
                const was = old?.[field] || null
                const is = record?.[field] || null
                if (was === is) return []
                const logged = (text: string | null) =>
                    text === null ? null : cut(text, LOGGED_TEXT)
                return [[field, { old: logged(was), new: logged(is) }] as const]
            })
            const isUnchanged = record !== null && old !== null && note === null
            if (isUnchanged && fields.length === 0) continue
            await auditEvent(db, {
                key: null,
                verb: verbOf(old, record),
                resourceType: parent,
                resourceId: id,
                label: entryLabel(row),
                actor: user.id,
                via: viaOf(user.session),
                // The history of a deleted record finds the book here
                metadata: { book: row.book, changes: Object.fromEntries(fields), lines: note },
            })
        }
    })
}

const ENTRIES = 'books/journal_entries'
const LINES = 'books/journal_lines'

const valuesOf = (line: Omit<LineValues, 'memo'> & { memo: string | null }) => ({
    position: line.position,
    account: line.account,
    customer: line.customer,
    vendor: line.vendor,
    debit: line.debit,
    credit: line.credit,
    memo: line.memo ?? '',
})
const noted = (values: LineValues) => ({ ...values, memo: cut(values.memo, NOTED_MEMO) })
const FIXED = ['doc_type', 'origin', 'replaces'] as const

bindDraft({
    parent: ENTRIES,
    lines: LINES,
    link: 'entry',
    maxLines: MAX_ENTRY_LINES,
    editable: ['date', 'memo', 'auto_reverse_on'],
    fixedFields: FIXED,
    noteOf({ record, old }) {
        const is = record && valuesOf(record)
        const was = old && valuesOf(old)
        if (is === null) return was && { op: 'delete', ...noted(was) }
        if (was === null) return { op: 'create', ...noted(is) }
        if (changedFields(is, was).length === 0) return null
        return { op: 'update', ...noted(is), old: noted(was) }
    },
    async restate(db, entry) {
        const { count, total } = await draftSum(db, entry)
        return { count, values: { total } }
    },
    checkLine: checkOneParty,
    checkLines: checkLineParties,
    links: [
        { field: 'entry', collection: ENTRIES },
        { field: 'account', collection: 'books/accounts' },
    ],
    messages: {
        conflict: messages.ENTRY_CONFLICT,
        posted: messages.entryPostedMessage,
        void: messages.entryVoidMessage,
        postedKept: messages.entryPostedKeptMessage,
        voidKept: messages.entryVoidKeptMessage,
        linesOfPosted: messages.linesOfPostedMessage,
        linesOfVoid: messages.linesOfVoidMessage,
        move: messages.LINE_MOVE,
        tooMany: messages.tooManyLinesMessage,
    },
})

// The journal only

// The `restrict` of `reverses_line` refuses the delete of a line that a reversal names before the hook of the lines
// runs, with no text. Only a posted line has such a name, so a draft pays no read. A posted line that nothing names gets
// its text from that hook, which also knows a line that the same write makes again
hooks.before(LINES, 'delete', async ({ record, authority, user, db }) => {
    if (authority !== 'user' || !record.posted) return
    if (user === null) throw noAccess()
    await requireBook({ user, admin: { db } }, record.book, 'write')
    const [reversed] = await db.find(LINES, {
        where: { reverses_line: { _eq: record.id } },
        fields: ['book'],
        limit: 1,
    })
    if (reversed === undefined) return
    const row = await db.get(ENTRIES, record.entry, { fields: ['status', 'doc_type', 'number'] })
    if (row === null) return
    const name = entryName(row)
    const message =
        row.status === 'void'
            ? messages.linesOfVoidMessage(name)
            : messages.linesOfPostedMessage(name)
    throw reject('line_fixed', message)
})

interface Days {
    date: string
    auto_reverse_on: string | null
}

function checkDays(record: Days) {
    const date = dayProblem(record.date)
    if (date !== null) {
        throw reject('post_date', messages.entryDateMessage(date), { field: 'date' })
    }
    // An empty text is a value, and the sweep of the auto-reverse would take it for a day
    if (record.auto_reverse_on === '') record.auto_reverse_on = null
    const reverse = record.auto_reverse_on ? dayProblem(record.auto_reverse_on) : null
    if (reverse !== null) {
        const message = messages.autoReverseDateMessage(reverse)
        throw reject('post_auto_reverse', message, { field: 'auto_reverse_on' })
    }
}

interface Correction {
    id: string
    book: string
    doc_type: string
    origin: string
    replaces: string | null
}

const refuseCorrection = (message: string) =>
    reject('correct_target', message, { field: 'replaces' })

/** A correction replaces a posted entry of its own kind. The post asks again. */
async function checkReplaced(db: Tx, entry: Correction) {
    if (!entry.replaces) return
    // The row is not there at this read, so the checks below would not see that it is a draft
    if (entry.replaces === entry.id) throw reject('entry_start', messages.REPLACES_DRAFT)
    await checkLinks(db, [{ ...entry }], [{ field: 'replaces', collection: ENTRIES }])
    const target = await db.get(ENTRIES, entry.replaces, {
        fields: ['status', 'origin', 'doc_type', 'number'],
    })
    // The relation refuses the id of a row that is not there
    if (target === null) return
    const name = entryName(target)
    if (target.origin === 'document') {
        const noun = entryNouns(target.doc_type).noun.toLowerCase()
        throw reject('entry_start', messages.documentEntryMessage(name, noun))
    }
    if (target.status === 'draft') throw reject('entry_start', messages.REPLACES_DRAFT)
    if (target.status === 'void') {
        throw refuseCorrection(messages.editedStatusMessage(name, target.status))
    }
    if (target.origin === 'void_reversal') {
        throw refuseCorrection(messages.editedVoidMessage(name))
    }
    if (target.doc_type !== entry.doc_type) throw refuseCorrection(messages.CORRECTION_DOC_TYPE)
    if (target.origin === entry.origin) return
    const isOpening = [target.origin, entry.origin].includes('opening_balance')
    throw refuseCorrection(isOpening ? messages.CORRECTION_OPENING : messages.CORRECTION_ORIGIN)
}

hooks.before(ENTRIES, 'create', async ({ record, authority, user, db }) => {
    if (authority === 'user') {
        record.created_by = user?.id ?? null
        record.revision = 0
        record.seen = 0
    } else if (!record.revision) {
        // With revision 0 and `seen` 0, one write with no statement would pass
        record.revision = 1
    }
    checkDays(record)
    checkLimit('journal_entries', record)
    if (record.origin === 'opening_balance' && record.doc_type === 'transfer') {
        throw reject('entry_start', messages.OPENING_TRANSFER)
    }
    await checkReplaced(db, record)
    // A replacement takes the key from its original at its post
    const key = record.status === 'void' ? null : openingKeyOf(record)
    if (key !== null) await checkOpening(db, record)
    // Also when there is none: a create with full authority keeps no key that it gave itself
    record.opening_key = record.replaces ? null : key
    if (record.currency) return
    const [settings] = await db.find('books/settings', {
        where: { book: { _eq: record.book } },
        fields: ['currency'],
        limit: 1,
    })
    record.currency = settings?.currency ?? ''
})

// No code voids an entry whose amounts stay in the sums of the accounts. Each entry that is void at the commit, and was
// not before the transaction, needs its posted reversal with the mirror of its lines: also a new row, and a draft that
// was posted and voided in the same transaction
hooks.beforeCommit(ENTRIES, async ({ changes, db }) => {
    for (const { id, record, old } of changes) {
        if (record?.status !== 'void' || old?.status === 'void') continue
        const reversal = await voidReversalOf(db, { entry: id, book: record.book })
        if (reversal && !(await unmirrored(db, { source: id, reversal: reversal.id }))) continue
        const message = messages.entryPostedMessage(entryName(old ?? record), 'status')
        throw reject('entry_fixed', message)
    }
})

hooks.before(ENTRIES, 'update', ({ record, old, authority }) => {
    if (authority !== 'user' || old.status !== 'draft') return
    for (const field of FIXED) {
        if (record[field] !== old[field]) throw fixed(field)
    }
    checkDays(record)
    checkLimit('journal_entries', record)
})
