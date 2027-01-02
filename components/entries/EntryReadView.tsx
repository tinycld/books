// The page of an entry that only reads: its fields, its links, its lines and what a person may do with it
import { LoadingState } from '@tinycld/core/client/components/LoadingState'
import { openPage } from '@tinycld/core/client/lib/open-page'
import { usePersons } from '@tinycld/core/client/lib/use-persons'
import type { ReactNode } from 'react'
import { useState } from 'react'
import { Pressable, ScrollView, Text, View } from 'react-native'
import { useAccounts } from '../../hooks/use-accounts'
import { useBookHref } from '../../hooks/use-book'
import type { Entry, EntryLine } from '../../hooks/use-entry'
import { useEntryBack } from '../../hooks/use-entry-back'
import { useEntryLinks } from '../../hooks/use-entry-links'
import { useNow } from '../../hooks/use-now'
import { useReadViewKeys } from '../../hooks/use-read-view-keys'
import type { EntryMoney } from '../../lib/entry-money'
import { type EntryActionId, entryActions, entryChangeNote } from '../../shared/entry-actions'
import {
    autoReversalOverdueAt,
    autoReversalState,
    autoReversalText,
    entryNumberText,
    reversedByText,
    reversesText,
    settledReversal,
    stampText,
} from '../../shared/entry-display'
import { entryTypeLabel, formatDay } from '../../shared/register'
import type { EntryDialogTarget } from '../../stores/entries-ui-store'
import { EntryDialogs } from './EntryDialogs'
import { EntryHeader } from './EntryHeader'
import { EntryReadActions } from './EntryReadActions'
import { EntryReadLines, EntryReadTotals } from './EntryReadLines'
import { EntryStatusBadge } from './EntryStatusBadge'

interface ReadViewProps {
    entry: Entry
    lines: EntryLine[]
    canWrite: boolean
    money: EntryMoney
}

function useReadModel({ entry, canWrite }: ReadViewProps) {
    const href = useBookHref()
    const links = useEntryLinks(entry)
    const { persons } = usePersons()
    const [dialog, setDialog] = useState<EntryDialogTarget | null>(null)
    const overdueAt = autoReversalOverdueAt(entry)
    const now = useNow(overdueAt === null ? [] : [overdueAt])
    const settled = settledReversal(links.reversals)
    const offered = entryActions(
        { ...entry, isReversed: settled.posted !== undefined || !links.hasReversals },
        canWrite
    )
    const ask = (kind: 'void' | 'reverse') => setDialog({ kind, entryId: entry.id })
    const run: Partial<Record<EntryActionId, () => void>> = {
        edit: () => openPage(href(`entries/new?replacesId=${entry.id}`)),
        void: () => ask('void'),
        reverse: () => ask('reverse'),
    }
    const can = (action: EntryActionId) => (offered.includes(action) ? run[action] : undefined)
    const nameOf = (id: string | null | undefined) =>
        persons.find(person => person.id === id)?.name ?? undefined
    const state = autoReversalState(entry, links.reversals, now)
    return {
        links,
        settled,
        dialog,
        setDialog,
        edit: can('edit'),
        voidEntry: can('void'),
        reverse: can('reverse'),
        autoReverse: autoReversalText(state, entry, settled),
        isOverdue: state === 'overdue',
        postedBy: stampText(nameOf(entry.posted_by), entry.posted_at),
        voidedBy: stampText(nameOf(entry.voided_by), entry.voided_at),
        openEntry: (id: string) => openPage(href(`entries/${id}`), { action: 'replace' }),
    }
}

type Model = ReturnType<typeof useReadModel>

interface DetailProps {
    id: string
    label: string
    value: string
    valueId?: string
    isAlert?: boolean
}

// The label and the value are one text, so that the row reads as one phrase
function Detail({ id, label, value, valueId, isAlert = false }: DetailProps) {
    if (value === '') return null
    const tone = isAlert ? 'text-danger' : 'text-foreground'
    return (
        <Text testID={`entry-detail-${id}`} className="text-xs text-muted-foreground">
            {label}
            {'\n'}
            <Text testID={valueId} className={`text-sm ${tone}`}>
                {value}
            </Text>
        </Text>
    )
}

function EntryLink({ id, text, onPress }: { id: string; text: string; onPress: () => void }) {
    return (
        <Pressable
            testID={id}
            accessibilityRole="link"
            onPress={onPress}
            className="min-h-11 justify-center"
        >
            <Text className="text-sm text-primary">{text}</Text>
        </Pressable>
    )
}

function Links({ entry, model }: { entry: Entry; model: Model }) {
    const { links, settled, openEntry } = model
    const reversedBy = reversedByText(settled.posted)
    const items: ReactNode[] = []
    if (entry.reverses) {
        const id = entry.reverses
        items.push(
            <EntryLink
                key="reverses"
                id="entry-link-reverses"
                text={reversesText(links.reversed?.number)}
                onPress={() => openEntry(id)}
            />
        )
    }
    if (settled.posted && reversedBy) {
        const { id } = settled.posted
        items.push(
            <EntryLink
                key="reversed-by"
                id="entry-link-reversed-by"
                text={reversedBy}
                onPress={() => openEntry(id)}
            />
        )
    }
    if (entry.replaces) {
        const id = entry.replaces
        items.push(
            <EntryLink
                key="replaces"
                id="entry-link-replaces"
                text={`Replaces ${links.replaced?.number || '…'}`}
                onPress={() => openEntry(id)}
            />
        )
    }
    return <View className="flex-row flex-wrap gap-x-6">{items}</View>
}

function ChangeNote({ docType, origin }: { docType: string; origin: string }) {
    const note = entryChangeNote(docType, origin)
    if (note === null) return null
    return (
        <Text testID="entry-change-note" className="text-sm text-muted-foreground">
            {note}
        </Text>
    )
}

function Fields({ entry, model }: { entry: Entry; model: Model }) {
    // The title names a journal entry, so another type says its type here
    const type =
        entry.doc_type === 'journal' ? '' : entryTypeLabel(entry.origin, entry.doc_type, '')
    return (
        <View className="gap-3 px-4">
            <View className="flex-row flex-wrap gap-x-6 gap-y-3">
                <Detail id="type" label="Type" value={type} />
                <Detail id="date" label="Date" value={formatDay(entry.date)} />
                <Detail
                    id="auto-reverse"
                    label="Auto-reverse on"
                    value={model.autoReverse}
                    valueId="entry-auto-reverse"
                    isAlert={model.isOverdue}
                />
                <Detail id="posted-by" label="Posted by" value={model.postedBy} />
                <Detail id="voided-by" label="Voided by" value={model.voidedBy} />
            </View>
            <Links entry={entry} model={model} />
            <Detail id="memo" label="Memo" value={entry.memo ?? ''} />
            <ChangeNote docType={entry.doc_type} origin={entry.origin} />
        </View>
    )
}

// The page shows whole: no account without its name, no stamp without its person and no reversed entry without its link
export function EntryReadView(props: ReadViewProps) {
    const accounts = useAccounts()
    const persons = usePersons()
    const links = useEntryLinks(props.entry)
    const isReady =
        (accounts.isReady || accounts.isError) &&
        (persons.isReady || persons.isError) &&
        links.hasReversals
    if (!isReady) return <LoadingState />
    return <ReadPage {...props} />
}

/** A journal entry is named so. Another type has its own name, before its number too */
function titleOf(entry: Entry) {
    const name =
        entry.doc_type === 'journal'
            ? 'Journal entry'
            : entryTypeLabel(entry.origin, entry.doc_type, '')
    return entry.number ? `${name} ${entryNumberText(entry)}` : name
}

function ReadPage(props: ReadViewProps) {
    const { entry, lines, money } = props
    const model = useReadModel(props)
    const back = useEntryBack()
    useReadViewKeys({ edit: model.edit, void: model.voidEntry, reverse: model.reverse })
    const total = (
        <Text testID="entry-big-total" className="shrink-0 text-xl font-semibold text-foreground">
            {money.show(entry.total ?? 0)}
        </Text>
    )
    return (
        <View testID="entry-read-only" className="min-w-0 flex-1 bg-background">
            <EntryHeader
                title={titleOf(entry)}
                back={back}
                badge={<EntryStatusBadge status={entry.status} />}
                total={total}
            />
            <ScrollView className="flex-1" contentContainerClassName="gap-4 py-4">
                <Fields entry={entry} model={model} />
                <EntryReadLines lines={lines} money={money} />
            </ScrollView>
            <EntryReadTotals lines={lines} money={money} />
            <EntryReadActions
                edit={model.edit}
                voidEntry={model.voidEntry}
                reverse={model.reverse}
            />
            <EntryDialogs
                target={model.dialog}
                onClose={() => model.setDialog(null)}
                onReversed={model.openEntry}
            />
        </View>
    )
}
