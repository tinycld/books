// The screen of one entry: the form while it is a draft that the person may write, else the page that only reads
import { usePackage } from '@ferrobase/client/react'
import { LoadingState } from '@tinycld/core/client/components/LoadingState'
import { openPage } from '@tinycld/core/client/lib/open-page'
import { useWritesAvailable } from '@tinycld/core/client/lib/use-writes-available'
import { useEffect, useState } from 'react'
import { useBookHref } from '../../hooks/use-book'
import { useBookAccess } from '../../hooks/use-book-access'
import { useBookCurrency } from '../../hooks/use-book-currency'
import { type DeleteDraft, useDeleteDraft } from '../../hooks/use-delete-draft'
import { type Entry, type EntryLine, useEntry } from '../../hooks/use-entry'
import { useEntryBack } from '../../hooks/use-entry-back'
import {
    type EntryBase,
    keptEntries,
    type SaveOutcome,
    type TakenEntry,
} from '../../hooks/use-entry-form'
import type { EntryMoney } from '../../lib/entry-money'
import { partiesOf, recordsOf, storedValues } from '../../lib/entry-values'
import { LoadFailed, withServerEntry } from '../../lib/server-entry'
import schema from '../../schema'
import { isJournalForm } from '../../shared/entry-actions'
import { DeleteDraftDialog } from './DeleteDraftDialog'
import { EntryForm } from './EntryForm'
import { EntryNotice } from './EntryNotice'
import { EntryReadView } from './EntryReadView'

const baseOf = (entry: Entry, lines: EntryLine[], money: EntryMoney): EntryBase => ({
    entryId: entry.id,
    revision: entry.revision ?? 0,
    lines: recordsOf(lines),
    values: storedValues(entry, lines, money),
    replaces: entry.replaces ?? undefined,
    parties: partiesOf(lines),
})

/** What another person did to a draft that is no draft now */
const takenOf = (entry: Entry | undefined): TakenEntry =>
    entry ? { kind: 'posted', entryId: entry.id, number: entry.number ?? '' } : { kind: 'deleted' }

interface DraftProps {
    held: EntryBase
    money: EntryMoney
    /** The number that a correction keeps */
    number?: string
    onReload: () => Promise<void>
    remove: DeleteDraft
    /** Where the screen goes after its draft */
    next: string | null
    setNext: (next: string) => void
    taken?: TakenEntry
}

function Draft({ held, money, number, onReload, remove, next, setNext, taken }: DraftProps) {
    const back = useEntryBack()
    const href = useBookHref()
    // Goes after the render that turned the guard off
    useEffect(() => {
        if (next) openPage(href(next), { action: 'replace' })
    }, [next, href])
    // A save stays on this screen and a post turns it into the page that only reads
    const onSaved = (_id: string, outcome: SaveOutcome) => {
        if (outcome === 'post-new') setNext('entries/new')
    }
    return (
        <>
            <EntryForm
                formKey={`entry:${held.entryId}`}
                initial={held}
                money={money}
                title="Journal entry"
                note={number ? `Replaces entry ${number}.` : undefined}
                number={number}
                back={back}
                onSaved={onSaved}
                onReload={onReload}
                onDelete={remove.open}
                isDeleted={remove.isDeleted || next !== null}
                taken={taken}
                onLeaveDeleted={() => setNext('entries')}
            />
            <DeleteDraftDialog remove={remove} />
        </>
    )
}

export function EntryScreen({ entryId }: { entryId: string }) {
    const found = useEntry(entryId)
    const { entry, lines } = found
    const original = useEntry(entry?.replaces ?? '')
    const access = useBookAccess()
    const { money, isReady } = useBookCurrency()
    // The form is made from the first draft that shows, one time: a later change of another person does not reach it,
    // so a save cannot remove a line that the form never showed
    const [held, setHeld] = useState<EntryBase | null>(null)
    // A reload makes a new form
    const [round, setRound] = useState(0)
    // Here, and not in the form: the row of a deleted draft is gone before the server answers, and the form, the
    // question and its refusal must stay
    const [next, setNext] = useState<string | null>(null)
    const forms = keptEntries.useForms()
    const remove = useDeleteDraft(id => {
        forms.drop(`entry:${id}`)
        setNext('entries')
    })
    const isDeleting = remove.isPending || remove.isDeleted || remove.error !== null
    const isSettled = !found.isLoading && isReady && !access.isLoading
    const isDraft =
        entry?.status === 'draft' &&
        access.canWrite &&
        isJournalForm({ doc_type: entry.doc_type, origin: entry.origin })
    if (!held && isSettled && entry && isDraft) setHeld(baseOf(entry, lines, money))
    // Only a good answer of the server takes the place of what is typed
    const books = usePackage('books')
    const writes = useWritesAvailable()
    const reload = async () => {
        if (!writes.available) throw new LoadFailed()
        const collections = {
            entries: books.collection(schema.journal_entries),
            lines: books.collection(schema.journal_lines),
        }
        await withServerEntry(collections, entryId, async stored => {
            forms.drop(`entry:${entryId}`)
            const isStillDraft = stored?.content.status === 'draft'
            setHeld(isStillDraft ? baseOf(stored.record, stored.rows, money) : null)
            setRound(count => count + 1)
        })
    }
    // Another person posted or deleted the draft, and the form holds text that it does not have: the form stays until
    // the person leaves the text
    const isUnsaved = keptEntries.useKept(kept => kept[`entry:${entryId}`]?.isChanged === true)
    const isTaken = isSettled && access.canWrite && entry?.status !== 'draft' && isUnsaved
    // A reload of the live queries can show loading for a moment: the form stays
    const isStaying = isDraft || isDeleting || isTaken || next !== null
    if (held && (isStaying || found.isLoading || found.isError)) {
        return (
            <Draft
                key={`${held.entryId}:${round}`}
                held={held}
                money={money}
                number={original.entry?.number ?? undefined}
                onReload={reload}
                remove={remove}
                next={next}
                setNext={setNext}
                taken={isTaken && !isDeleting ? takenOf(entry) : undefined}
            />
        )
    }
    if (found.isError) {
        return (
            <EntryNotice
                testID="entry-load-error"
                message="Could not load this entry"
                onRetry={found.retry}
            />
        )
    }
    if (!isSettled) return <LoadingState />
    if (!entry) return <EntryNotice testID="entry-not-found" message="This entry does not exist" />
    return <EntryReadView entry={entry} lines={lines} canWrite={access.canWrite} money={money} />
}
