// The screen of one entry: the form while it is a draft that the person may write, else the page that only reads
import { LoadingState } from '@tinycld/core/client/components/LoadingState'
import { openPage } from '@tinycld/core/client/lib/open-page'
import { useEffect, useState } from 'react'
import { useBookHref } from '../../hooks/use-book'
import { useBookAccess } from '../../hooks/use-book-access'
import { useBookCurrency } from '../../hooks/use-book-currency'
import { type DeleteDraft, useDeleteDraft } from '../../hooks/use-delete-draft'
import { type Entry, type EntryLine, useEntry } from '../../hooks/use-entry'
import { useEntryBack } from '../../hooks/use-entry-back'
import { type EntryBase, keptEntries, type SaveOutcome } from '../../hooks/use-entry-form'
import type { EntryMoney } from '../../lib/entry-money'
import { recordsOf, storedValues } from '../../lib/entry-values'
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
})

interface DraftProps {
    held: EntryBase
    money: EntryMoney
    /** The number that a correction keeps */
    number?: string
    onReload: () => void
    remove: DeleteDraft
    /** Where the screen goes after its draft */
    next: string | null
    setNext: (next: string) => void
}

function Draft({ held, money, number, onReload, remove, next, setNext }: DraftProps) {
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
    const isDraft = entry?.status === 'draft' && access.canWrite
    if (!held && isSettled && entry && isDraft) setHeld(baseOf(entry, lines, money))
    // The rows are live, so the next form starts from the entry as it is now
    const reload = () => {
        forms.drop(`entry:${entryId}`)
        setHeld(null)
        setRound(count => count + 1)
    }
    // A reload of the live queries can show loading for a moment: the form stays
    if (held && (isDraft || isDeleting || found.isLoading || found.isError)) {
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
