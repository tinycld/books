// A new journal entry, or the correction of a posted one: nothing is written until a save
import { newId } from '@ferrobase/client'
import { LoadingState } from '@tinycld/core/client/components/LoadingState'
import { openPage } from '@tinycld/core/client/lib/open-page'
import { useEffect, useState } from 'react'
import { useBook, useBookHref } from '../../hooks/use-book'
import { useBookAccess } from '../../hooks/use-book-access'
import { useBookCurrency } from '../../hooks/use-book-currency'
import { type Entry, type EntryLine, useEntry } from '../../hooks/use-entry'
import { useEntryBack } from '../../hooks/use-entry-back'
import type { EntryBase, LineParty, SaveOutcome } from '../../hooks/use-entry-form'
import type { EntryMoney } from '../../lib/entry-money'
import { newEntryValues, storedValues } from '../../lib/entry-values'
import { isJournalForm } from '../../shared/entry-actions'
import { localDay } from '../../shared/register'
import { EntryForm } from './EntryForm'
import { EntryNotice } from './EntryNotice'

/** Goes on after the render that saved: the form then asks nothing on the way out */
function useAfterSave(next: () => void) {
    const href = useBookHref()
    const [target, setTarget] = useState<string | null>(null)
    useEffect(() => {
        if (target) openPage(href(target), { action: 'replace' })
    }, [target, href])
    return {
        isLeaving: target !== null,
        onSaved: (entryId: string, outcome: SaveOutcome) => {
            if (outcome === 'post-new') next()
            else setTarget(`entries/${entryId}`)
        },
    }
}

interface FreshProps {
    money: EntryMoney
    onNext: () => void
}

function FreshForm({ money, onNext }: FreshProps) {
    const book = useBook()
    const back = useEntryBack()
    const { onSaved, isLeaving } = useAfterSave(onNext)
    const [initial] = useState<EntryBase>(() => ({
        entryId: null,
        revision: 0,
        lines: [],
        values: newEntryValues(localDay(new Date())),
    }))
    return (
        <EntryForm
            formKey={`new:${book.id}`}
            initial={initial}
            money={money}
            title="New journal entry"
            back={back}
            onSaved={onSaved}
            isDeleted={isLeaving}
        />
    )
}

/** A new draft with the figures of a posted entry. Each copied line is a new one, with the party of its line */
function correctionOf(original: Entry, lines: EntryLine[], money: EntryMoney): EntryBase {
    const values = storedValues(original, lines, money)
    const parties: Record<string, LineParty> = {}
    const copies = values.lines.map(line => {
        const id = newId()
        const source = lines.find(one => one.id === line.id)
        parties[id] = {
            customer: source?.customer || undefined,
            vendor: source?.vendor || undefined,
        }
        return { ...line, id }
    })
    return {
        entryId: null,
        revision: 0,
        lines: [],
        values: { ...values, lines: copies },
        replaces: original.id,
        parties,
    }
}

// The post voids the original while this screen is up, so the form starts from it one time only
function Correction({ replaces, money }: { replaces: string; money: EntryMoney }) {
    const back = useEntryBack()
    const { onSaved, isLeaving } = useAfterSave(() => {})
    const found = useEntry(replaces)
    const [held, setHeld] = useState<{ initial: EntryBase; number: string } | null>(null)
    const original = found.entry
    const canReplace =
        original?.status === 'posted' &&
        isJournalForm({ doc_type: original.doc_type, origin: original.origin })
    if (!held && !found.isLoading && original && canReplace) {
        setHeld({
            number: original.number ?? '',
            initial: correctionOf(original, found.lines, money),
        })
    }
    if (held) {
        return (
            <EntryForm
                formKey={`replace:${replaces}`}
                initial={held.initial}
                money={money}
                title="Journal entry"
                note={`Replaces entry ${held.number}. Posting voids entry ${held.number} and gives this one its number.`}
                number={held.number}
                back={back}
                onSaved={onSaved}
                isDeleted={isLeaving}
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
    if (found.isLoading) return <LoadingState />
    return <EntryNotice testID="entry-not-found" message="This entry cannot be edited" />
}

export function NewEntryScreen({ replaces }: { replaces?: string }) {
    const access = useBookAccess()
    const { money, isReady } = useBookCurrency()
    // "Post & new" stays on this screen: each round is a new form
    const [round, setRound] = useState(0)
    if (access.isLoading || !isReady) return <LoadingState />
    if (!access.canWrite) {
        return (
            <EntryNotice
                testID="entry-no-access"
                message="You need bookkeeper access to create entries"
            />
        )
    }
    if (replaces) {
        return <Correction key={replaces} replaces={replaces} money={money} />
    }
    return <FreshForm key={round} money={money} onNext={() => setRound(round + 1)} />
}
