// The form of a journal entry: its typed values, the save of a draft and the post
import { type Connection, FerrobaseError, newId } from '@ferrobase/client'
import { useFerrobase, usePackage } from '@ferrobase/client/react'
import { eq } from '@tanstack/db'
import { useLiveQuery } from '@tanstack/react-db'
import { errorToString, isSessionEnd } from '@tinycld/core/client/lib/errors'
import { atomic, performMutations, useMutation } from '@tinycld/core/client/lib/mutations'
import { useWritesAvailable } from '@tinycld/core/client/lib/use-writes-available'
import { useForm, zodResolver } from '@tinycld/core/client/ui/form'
import { useEffect, useRef, useState } from 'react'
import type { FieldErrors } from 'react-hook-form'
import type { Rpc } from '../ferrobase-rpc'
import { ENTRY_LOAD_FAILED, failureOf, NOT_SAVED_TEXT, OFFLINE_TEXT } from '../lib/entry-failure'
import type { EntryMoney } from '../lib/entry-money'
import { copyValues, sameValues } from '../lib/entry-values'
import { LoadFailed, withServerEntry } from '../lib/server-entry'
import schema from '../schema'
import {
    createLineSums,
    dropBlankLines,
    type EntryLineRecord,
    formIndexOfLine,
    type LineParty,
    linePlan,
} from '../shared/entry-lines'
import { type EntryContent, judgeLost, sameContent } from '../shared/entry-lost'
import {
    type EntryFormValues,
    entryFormSchema,
    fieldErrors,
    linesFaults,
} from '../shared/entry-schema'
import { ENTRY_CONFLICT } from '../shared/messages'
import { createKeptForms } from '../stores/kept-form-store'
import { useBook } from './use-book'
import { useEntryLines } from './use-entry-lines'
import { useKeptValues } from './use-kept-values'

const HEADER_FIELDS = ['date', 'autoReverseOn', 'memo'] as const
const LINE_COLUMNS = ['account', 'debit', 'credit', 'memo'] as const
// The message about all lines, and that of the server. The types of the library know no name for them in each method
const LINES_ROOT = 'lines.root' as `lines.${number}`
const SERVER_ROOT = 'root.server' as `lines.${number}`

/** The entry was taken from the form: posted by a write that the form does not hold, or deleted. */
export type TakenEntry = { kind: 'posted'; entryId: string; number: string } | { kind: 'deleted' }

/** What the form started from, or what its last save wrote. */
export interface EntryBase {
    /** Null until the draft is saved */
    entryId: string | null
    revision: number
    lines: EntryLineRecord[]
    values: EntryFormValues
    /** The posted entry that a new draft replaces */
    replaces?: string
    /** The parties of the lines, by the id of the line of the form */
    parties?: Record<string, LineParty>
    /** A write got no answer: what it sent. The next press asks the server what it has */
    unsure?: { content: EntryContent; values: EntryFormValues }
}

interface Kept {
    values: EntryFormValues
    base: EntryBase
    /** The id of a new draft: each try to save it uses the same one */
    draftId: string
    /** A way out would lose typed text */
    isDirty: boolean
    /** The text is not what the server has from this form, also while a save of it is on its way */
    isChanged: boolean
}

export const keptEntries = createKeptForms<Kept>()

export type SaveOutcome = 'draft' | 'post' | 'post-new'

interface EntryFormOptions {
    /** One key for each form that a person can leave and come back to */
    formKey: string
    initial: EntryBase
    money: EntryMoney
    onSaved: (entryId: string, outcome: SaveOutcome) => void
}

class Refusal extends Error {
    constructor(readonly reason: string) {
        super(reason)
    }
}

/** The entry is posted, and the posted one does not hold what this press has */
class PostedWithout extends Error {
    constructor(
        readonly entryId: string,
        readonly number: string
    ) {
        super('posted without the last changes')
    }
}

// With no answer, or with the entry of an insert already there, the server can have what was sent
const canBeStored = (error: unknown) =>
    error instanceof FerrobaseError && ['unknown_outcome', 'conflict'].includes(error.code)

export function useEntryForm({ formKey, initial, money, onSaved }: EntryFormOptions) {
    const book = useBook()
    const books = usePackage('books')
    const entries = books.collection(schema.journal_entries)
    const lines = books.collection(schema.journal_lines)
    const connection = useFerrobase().connection as Connection<Rpc>
    const writes = useWritesAvailable()

    // Of the user at the mount: it writes nothing after that user's session ended
    const forms = keptEntries.useForms()
    const [start] = useState(
        () =>
            forms.read(formKey) ?? {
                values: copyValues(initial.values),
                base: initial,
                draftId: newId(),
                isDirty: false,
            }
    )
    const base = useRef(start.base)
    const mode = useRef<'draft' | 'post'>('draft')
    const [entryId, setEntryId] = useState(start.base.entryId)
    // A new draft has no other query that holds its rows, and a later save changes them
    useLiveQuery({
        queryKey: ['books-entry-form-entry', entryId],
        query: q => (entryId ? q.from({ e: entries }).where(({ e }) => eq(e.id, entryId)) : null),
    })
    useLiveQuery({
        queryKey: ['books-entry-form-lines', entryId],
        query: q => (entryId ? q.from({ l: lines }).where(({ l }) => eq(l.entry, entryId)) : null),
    })

    const form = useForm<EntryFormValues>({
        defaultValues: start.values,
        // A line with an error can be unmounted, where the library would take the next one: `jumpToError` does it
        shouldFocusError: false,
        resolver: (values, context, options) => {
            const errors = fieldErrors(money.parse, values, options.names)
            if (!errors) {
                const schema = entryFormSchema(money.parse, mode.current)
                return zodResolver(schema)(values, context, options)
            }
            const isGood = Object.keys(errors).length === 0
            return isGood ? { values, errors: {} } : { values: {}, errors }
        },
    })
    const lineList = useEntryLines(form)
    const [sums] = useState(() => {
        const kept = createLineSums(money.parse)
        kept.reset(start.values.lines)
        return kept
    })

    // A save can end after the person discarded the form: nothing of it is kept then
    const isDiscarded = useRef(false)
    const sent = useRef<EntryFormValues | null>(null)
    const [posted, setPosted] = useState<TakenEntry | null>(null)
    // Read before the render of `posted`
    const isPostedWithout = useRef(false)
    const remember = () => {
        if (isDiscarded.current) return
        const values = copyValues(form.getValues())
        const isChanged = isPostedWithout.current || !sameValues(values, base.current.values)
        // While a save is on its way, a way out loses only what was typed after it
        const isDirty = sent.current ? !sameValues(values, sent.current) : isChanged
        // A new form with a saved draft keeps the draft, so its next save writes the same one
        // The copy stays until the server has the text, so a save that fails loses nothing
        const isHeld =
            isChanged ||
            base.current.unsure !== undefined ||
            (base.current.entryId !== null && !formKey.startsWith('entry:'))
        if (!isHeld) return forms.drop(formKey)
        const draftId = start.draftId
        forms.keep(formKey, { values, base: base.current, draftId, isDirty, isChanged })
    }
    const kept = useKeptValues(remember)
    const refusedLine = useRef<number | null>(null)

    const sumAgain = (name: string | undefined) => {
        const index = /^lines\.(\d+)\./.exec(name ?? '')?.[1]
        if (index !== undefined) {
            sums.change(Number(index), form.getValues(`lines.${Number(index)}`))
        } else if (name === undefined || name === 'lines') {
            sums.reset(form.getValues('lines'))
        }
    }
    // A message about the whole entry follows the lines only while it shows, so a clean form is not checked early
    const checkLinesAgain = () => {
        const shown = form.getFieldState('lines').error?.root
        if (!shown) return
        const fault = linesFaults(sums.read(), mode.current)[0]
        if (fault === undefined) form.clearErrors(LINES_ROOT)
        else if (fault !== shown.message) {
            form.setError(LINES_ROOT, { type: 'custom', message: fault })
        }
    }
    const onEdit = (name: string | undefined) => {
        // A refusal is about the values that were sent. A conflict stays until the draft is read again. Only a
        // message that shows is cleared: each clear renders all fields again
        if (form.getFieldState(SERVER_ROOT).invalid) form.clearErrors('root.server')
        const refused = refusedLine.current
        if (refused !== null) {
            refusedLine.current = null
            form.clearErrors(`lines.${refused}.id`)
        }
        sumAgain(name)
        checkLinesAgain()
        if (!isDiscarded.current) kept.later()
    }
    const onEditRef = useRef(onEdit)
    onEditRef.current = onEdit
    const { subscribe } = form
    useEffect(
        () =>
            subscribe({
                formState: { values: true },
                callback: ({ name }) => onEditRef.current(name),
            }),
        [subscribe]
    )

    const rowsOf = (values: EntryFormValues): EntryLineRecord[] =>
        dropBlankLines(values.lines).map((line, position) => ({
            id: line.id,
            account: line.account,
            debit: money.parse(line.debit) ?? 0,
            credit: money.parse(line.credit) ?? 0,
            memo: line.memo,
            position,
        }))

    const headerOf = (values: EntryFormValues) => ({
        date: values.date,
        memo: values.memo,
        auto_reverse_on: values.autoReverseOn,
    })

    /** What the entry holds after a good write of `values` */
    const contentOf = (values: EntryFormValues): EntryContent => {
        const { date, memo, autoReverseOn } = values
        const { parties } = base.current
        const withParty = rowsOf(values).map(row => ({ ...row, ...parties?.[row.id] }))
        return { date, memo, autoReverseOn, lines: withParty }
    }

    /** Sends a write or a post of `values`. With no answer, the form remembers what it sent. */
    const tracked = async (values: EntryFormValues, send: () => Promise<unknown>) => {
        try {
            await send()
        } catch (error) {
            if (canBeStored(error)) {
                base.current = {
                    ...base.current,
                    unsure: { content: contentOf(values), values: copyValues(values) },
                }
            }
            throw error
        }
    }

    const createDraft = async (values: EntryFormValues, rows: EntryLineRecord[]) => {
        const id = start.draftId
        const { replaces, parties } = base.current
        await tracked(values, () =>
            performMutations(function* () {
                yield atomic(() => {
                    entries.insert({
                        id,
                        book: book.id,
                        ...headerOf(values),
                        status: 'draft',
                        doc_type: 'journal',
                        origin: 'manual',
                        seen: 0,
                        ...(replaces ? { replaces } : {}),
                    })
                    for (const row of rows) {
                        lines.insert({ ...row, ...parties?.[row.id], entry: id, book: book.id })
                    }
                })
            })
        )
        return { entryId: id, revision: 1 }
    }

    const changeDraft = async (id: string, values: EntryFormValues, rows: EntryLineRecord[]) => {
        const { revision, lines: saved, values: before } = base.current
        const stored = entries.get(id)?.revision
        // A write of only lines states no revision of its own, so the form asks too
        if (stored !== undefined && stored !== revision) throw new Refusal('conflict_revision')
        const plan = linePlan(saved, rows)
        const header = headerOf(values)
        const isSame =
            plan.inserts.length + plan.updates.length + plan.removes.length === 0 &&
            sameValues({ ...before, lines: [] }, { ...values, lines: [] })
        if (isSame) return { entryId: id, revision }
        await tracked(values, () =>
            atomic(() => {
                for (const lineId of plan.removes) lines.delete(lineId)
                for (const { id: lineId, ...row } of plan.updates) {
                    lines.update(lineId, draft => {
                        Object.assign(draft, row)
                    })
                }
                for (const row of plan.inserts) lines.insert({ ...row, entry: id, book: book.id })
                entries.update(id, draft => {
                    Object.assign(draft, header)
                    draft.seen = revision
                })
            }).when('settled')
        )
        return { entryId: id, revision: revision + 1 }
    }

    const save = async (values: EntryFormValues) => {
        const rows = rowsOf(values)
        const id = base.current.entryId
        const saved = id ? await changeDraft(id, values, rows) : await createDraft(values, rows)
        base.current = { ...base.current, ...saved, lines: rows, values: copyValues(values) }
        sent.current = null
        setEntryId(saved.entryId)
        // The person can have typed more during the save
        kept.now()
        return saved
    }

    const send = async (values: EntryFormValues, outcome: SaveOutcome) => {
        const { entryId: id, revision } = await save(values)
        if (outcome === 'draft') return { id, isPosted: false }
        await tracked(values, () => connection.call('books.postEntry', { id, revision }))
        return { id, isPosted: true }
    }

    // After a write with no answer, the server says what it has before anything more is sent
    const sendAgain = (values: EntryFormValues, outcome: SaveOutcome) => {
        const { unsure } = base.current
        if (!unsure) return send(values, outcome)
        const id = base.current.entryId ?? start.draftId
        return withServerEntry({ entries, lines }, id, async stored => {
            const { entryId: saved, revision } = base.current
            const verdict = judgeLost(stored?.content ?? null, unsure.content, revision)
            const isGone = verdict === 'absent' && saved !== null
            if (verdict === 'other' || isGone) throw new Refusal('conflict_revision')
            if (verdict === 'posted' && stored) {
                // A success only when the posted entry is what this press has: else the text would go with no word
                if (sameContent(stored.content, contentOf(values))) return { id, isPosted: true }
                throw new PostedWithout(id, stored.record.number ?? '')
            }
            const landed =
                verdict === 'ours' && stored
                    ? {
                          entryId: id,
                          revision: stored.content.revision,
                          lines: unsure.content.lines,
                          values: unsure.values,
                      }
                    : {}
            base.current = { ...base.current, ...landed, unsure: undefined }
            setEntryId(base.current.entryId)
            return send(values, outcome)
        })
    }

    const work = useMutation({
        mutationFn: ({ values, outcome }: { values: EntryFormValues; outcome: SaveOutcome }) => {
            sent.current = values
            kept.now()
            return sendAgain(values, outcome)
        },
        onSuccess: ({ id, isPosted }, { outcome }) => {
            kept.flush()
            if (isPosted) forms.drop(formKey)
            else if (!formKey.startsWith('entry:')) moveKeptForm(id)
            // A save can find the entry posted: then the screen shows the posted entry
            onSaved(id, isPosted && outcome === 'draft' ? 'post' : outcome)
        },
        onError: error => {
            // Another user can be on the screen
            if (isSessionEnd(error)) return
            sent.current = null
            if (error instanceof PostedWithout) {
                isPostedWithout.current = true
                const { entryId: taken, number } = error
                setPosted({ kind: 'posted', entryId: taken, number })
            }
            kept.now()
            if (!(error instanceof PostedWithout)) showFailure(error)
        },
    })

    // The draft now has its own screen. What was typed during the save goes there with it
    const moveKeptForm = (id: string) => {
        const kept = forms.read(formKey)
        forms.drop(formKey)
        if (kept?.isDirty) forms.keep(`entry:${id}`, kept)
    }

    /** Offline: a saved draft with no newer text is on the server, each other text is only here */
    const offlineText = () => {
        const isStored =
            base.current.entryId !== null &&
            sameValues(copyValues(form.getValues()), base.current.values)
        return isStored ? OFFLINE_TEXT : NOT_SAVED_TEXT
    }

    const failureFor = (error: unknown) => {
        if (error instanceof Refusal) return { reason: error.reason, message: ENTRY_CONFLICT }
        if (error instanceof LoadFailed) return { reason: '', message: ENTRY_LOAD_FAILED }
        const found = failureOf(error, errorToString(error))
        return found.reason === 'offline' ? { ...found, message: offlineText() } : found
    }

    const showFailure = (error: unknown) => {
        const failure: { reason: string; message: string; field?: string } = failureFor(error)
        if (failure.reason === 'conflict_revision') {
            form.setError('root.conflict', { type: 'server', message: failure.message })
            return
        }
        const line = /^lines\.(\d+)$/.exec(failure.field ?? '')
        const index = line ? formIndexOfLine(form.getValues('lines'), Number(line[1]) + 1) : -1
        if (index >= 0) {
            refusedLine.current = index
            form.setError(`lines.${index}.id`, { type: 'server', message: failure.message })
            lineList.actions.show(index, 'account')
        } else if (failure.field === 'date') {
            form.setError('date', { type: 'server', message: failure.message })
        } else if (failure.field === 'auto_reverse_on') {
            form.setError('autoReverseOn', { type: 'server', message: failure.message })
        } else {
            form.setError('root.server', { type: 'server', message: failure.message })
        }
    }

    /** The focus to the first field with an error, in the order of the screen */
    const jumpToError = (errors: FieldErrors<EntryFormValues>) => {
        const header = HEADER_FIELDS.find(name => errors[name])
        if (header) return form.setFocus(header)
        // A refused array has its errors by index, and `find` skips the holes
        const rows = Array.from(form.getValues('lines'), (_, index) => errors.lines?.[index])
        const index = rows.findIndex(row => row !== undefined)
        if (index < 0) return
        const column = LINE_COLUMNS.find(name => rows[index]?.[name]) ?? 'account'
        lineList.actions.show(index, column)
    }

    // Two presses in one tick see the same state, so a ref
    const inFlight = useRef(false)
    const submit = (outcome: SaveOutcome) => async () => {
        if (inFlight.current) return
        form.clearErrors('root')
        refusedLine.current = null
        // The next press asks the server again
        isPostedWithout.current = false
        setPosted(null)
        // A write would wait in the connection with no word to the person, so none is sent
        if (!writes.available) {
            form.setError('root.server', { type: 'client', message: offlineText() })
            return
        }
        inFlight.current = true
        mode.current = outcome === 'draft' ? 'draft' : 'post'
        try {
            await form.handleSubmit(async values => {
                // `onError` of the mutation shows a failure
                await work.mutateAsync({ values: copyValues(values), outcome }).catch(() => {})
            }, jumpToError)()
        } finally {
            inFlight.current = false
        }
    }

    const isKeptDirty = keptEntries.useKept(all => all[formKey]?.isDirty === true)

    return {
        form,
        lineList,
        sums,
        entryId,
        posted,
        isDirty: kept.isTyped || isKeptDirty,
        /** Copies what waits. True: typed text would be lost by a way out */
        flush: () => {
            kept.flush()
            return forms.read(formKey)?.isDirty === true
        },
        isPending: work.isPending,
        // A post is final: nothing can be typed while it is on its way
        isLocked: work.isPending && work.variables?.outcome !== 'draft',
        saveDraft: submit('draft'),
        post: submit('post'),
        postAndNew: submit('post-new'),
        discard: () => {
            isDiscarded.current = true
            kept.stop()
            forms.drop(formKey)
        },
    }
}

export type EntryFormModel = ReturnType<typeof useEntryForm>
