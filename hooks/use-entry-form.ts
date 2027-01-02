// The form of a journal entry: its typed values, the save of a draft and the post
import type { Connection } from '@ferrobase/client'
import { useFerrobase, usePackage } from '@ferrobase/client/react'
import { eq } from '@tanstack/db'
import { useLiveQuery } from '@tanstack/react-db'
import { errorToString, isSessionEnd } from '@tinycld/core/client/lib/errors'
import { atomic, useMutation } from '@tinycld/core/client/lib/mutations'
import {
    makeNewRecord,
    type RecordOfDraft,
    saveNewRecord,
} from '@tinycld/core/client/lib/new-record'
import { useWritesAvailable } from '@tinycld/core/client/lib/use-writes-available'
import { useForm, zodResolver } from '@tinycld/core/client/ui/form'
import { useEffect, useRef, useState } from 'react'
import type { Rpc } from '../ferrobase-rpc'
import { failureOf, NOT_SAVED_TEXT, OFFLINE_TEXT } from '../lib/entry-failure'
import type { EntryMoney } from '../lib/entry-money'
import { copyValues, sameValues } from '../lib/entry-values'
import schema from '../schema'
import {
    dropBlankLines,
    type EntryLineRecord,
    formIndexOfLine,
    linePlan,
} from '../shared/entry-lines'
import { type EntryFormValues, entryFormSchema } from '../shared/entry-schema'
import { ENTRY_CONFLICT } from '../shared/messages'
import { createKeptForms } from '../stores/kept-form-store'
import { useBook } from './use-book'

/** What the form started from, or what its last save wrote. */
export interface EntryBase {
    /** Null until the draft is saved */
    entryId: string | null
    revision: number
    lines: EntryLineRecord[]
    values: EntryFormValues
    /** The posted entry that a new draft replaces */
    replaces?: string
}

interface Kept {
    values: EntryFormValues
    base: EntryBase
    record: RecordOfDraft
    isDirty: boolean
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
                record: makeNewRecord(),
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
        resolver: (values, context, options) =>
            zodResolver(entryFormSchema(money.parse, mode.current))(values, context, options),
    })

    // A save can end after the person discarded the form: nothing of it is kept then
    const isDiscarded = useRef(false)
    const sent = useRef<EntryFormValues | null>(null)
    const remember = () => {
        if (isDiscarded.current) return
        const values = copyValues(form.getValues())
        const isChanged = !sameValues(values, base.current.values)
        // While a save is on its way, a way out loses only what was typed after it
        const isDirty = !sameValues(values, sent.current ?? base.current.values)
        // A new form with a saved draft keeps the draft, so its next save writes the same one
        // The copy stays until the server has the text, so a save that fails loses nothing
        const isHeld = isChanged || (base.current.entryId !== null && !formKey.startsWith('entry:'))
        if (!isHeld) return forms.drop(formKey)
        forms.keep(formKey, { values, base: base.current, record: start.record, isDirty })
    }
    const rememberRef = useRef(remember)
    rememberRef.current = remember
    const { subscribe } = form
    useEffect(
        () =>
            subscribe({
                formState: { values: true },
                callback: () => {
                    // A refusal is about the values that were sent. A conflict stays until the draft is read again
                    form.clearErrors('root.server')
                    const refused = refusedLine.current
                    if (refused !== null) {
                        refusedLine.current = null
                        form.clearErrors(`lines.${refused}.id`)
                    }
                    rememberRef.current()
                },
            }),
        [subscribe, form.clearErrors]
    )
    const refusedLine = useRef<number | null>(null)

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

    const attempt = useRef(0)
    const createDraft = async (values: EntryFormValues, rows: EntryLineRecord[]) => {
        const record = start.record
        const { id, sent } = record.store.getState()
        const header = headerOf(values)
        const replaces = base.current.replaces
        attempt.current += 1
        await saveNewRecord(entries, record, {
            // `seen` differs at each try, so a save after a lost answer states the entry also when only a line changed
            values: { ...header, seen: attempt.current, lines: rows },
            rows: {
                lines: {
                    collection: lines,
                    parent: 'entry',
                    position: 'position',
                    added: { book: book.id },
                },
            },
            insert: newEntryId =>
                atomic(() => {
                    entries.insert({
                        id: newEntryId,
                        book: book.id,
                        ...header,
                        status: 'draft',
                        doc_type: 'journal',
                        origin: 'manual',
                        seen: 0,
                        ...(replaces ? { replaces } : {}),
                    })
                    for (const row of rows) {
                        lines.insert({ ...row, entry: newEntryId, book: book.id })
                    }
                }),
            change: (storedId, { seen: _seen, ...changed }) =>
                entries.update(storedId, draft => {
                    Object.assign(draft, changed)
                    draft.seen = draft.revision ?? 0
                }),
        })
        const revision = sent.length > 0 ? (entries.get(id)?.revision ?? 1) : 1
        return { entryId: id, revision }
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
        await atomic(() => {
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
        rememberRef.current()
        return saved
    }

    const work = useMutation({
        mutationFn: async ({
            values,
            outcome,
        }: {
            values: EntryFormValues
            outcome: SaveOutcome
        }) => {
            sent.current = values
            rememberRef.current()
            const { entryId: id, revision } = await save(values)
            if (outcome !== 'draft') {
                // After a lost answer the entry can be posted already
                if (entries.get(id)?.status !== 'posted') {
                    await connection.call('books.postEntry', { id, revision })
                }
                forms.drop(formKey)
            }
            return id
        },
        onSuccess: (id, { outcome }) => {
            if (outcome === 'draft' && !formKey.startsWith('entry:')) moveKeptForm(id)
            onSaved(id, outcome)
        },
        onError: error => {
            // Another user can be on the screen
            if (isSessionEnd(error)) return
            sent.current = null
            rememberRef.current()
            showFailure(error)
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

    const showFailure = (error: unknown) => {
        const found =
            error instanceof Refusal
                ? { reason: error.reason, field: undefined, message: ENTRY_CONFLICT }
                : failureOf(error, errorToString(error))
        const failure = found.reason === 'offline' ? { ...found, message: offlineText() } : found
        if (failure.reason === 'conflict_revision') {
            form.setError('root.conflict', { type: 'server', message: failure.message })
            return
        }
        const line = /^lines\.(\d+)$/.exec(failure.field ?? '')
        const index = line ? formIndexOfLine(form.getValues('lines'), Number(line[1]) + 1) : -1
        if (index >= 0) {
            refusedLine.current = index
            form.setError(`lines.${index}.id`, { type: 'server', message: failure.message })
        } else if (failure.field === 'date') {
            form.setError('date', { type: 'server', message: failure.message })
        } else if (failure.field === 'auto_reverse_on') {
            form.setError('autoReverseOn', { type: 'server', message: failure.message })
        } else {
            form.setError('root.server', { type: 'server', message: failure.message })
        }
    }

    // Two presses in one tick see the same state, so a ref
    const inFlight = useRef(false)
    const submit = (outcome: SaveOutcome) => async () => {
        if (inFlight.current) return
        form.clearErrors('root')
        refusedLine.current = null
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
            })()
        } finally {
            inFlight.current = false
        }
    }

    const isDirty = keptEntries.use(forms => forms[formKey]?.isDirty === true)

    return {
        form,
        entryId,
        isDirty,
        isPending: work.isPending,
        saveDraft: submit('draft'),
        post: submit('post'),
        postAndNew: submit('post-new'),
        discard: () => {
            isDiscarded.current = true
            forms.drop(formKey)
        },
    }
}

export type EntryFormModel = ReturnType<typeof useEntryForm>
