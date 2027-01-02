// The page of an entry that only reads: its fields, its links, its lines and what a person may do with it
import { LoadingState } from '@tinycld/core/client/components/LoadingState'
import { useBreakpoint } from '@tinycld/core/client/components/workspace/use-breakpoint'
import { openPage } from '@tinycld/core/client/lib/open-page'
import { usePersons } from '@tinycld/core/client/lib/use-persons'
import { Button, ButtonText } from '@tinycld/core/client/ui/button'
import { Menu } from '@tinycld/core/client/ui/menu'
import type { ReactNode } from 'react'
import { useState } from 'react'
import { Pressable, ScrollView, Text, View } from 'react-native'
import { accountLabel } from '../../hooks/use-account-options'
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

function ChangeNote({ docType }: { docType: string }) {
    const note = entryChangeNote(docType)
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
            <ChangeNote docType={entry.doc_type} />
        </View>
    )
}

interface LineViewProps {
    line: EntryLine
    index: number
    account: string
    money: EntryMoney
}

function LineCell({ id, text, className }: { id: string; text: string; className: string }) {
    return (
        <View testID={id} className={className}>
            <Text className="text-sm text-foreground">{text}</Text>
        </View>
    )
}

function LineRow({ line, index, account, money }: LineViewProps) {
    return (
        <View
            testID={`entry-line-${index}`}
            className="min-h-11 flex-row items-center gap-2 border-b border-border px-4 py-1"
        >
            <LineCell
                id={`entry-line-account-${index}`}
                text={account}
                className="min-w-0 flex-[3]"
            />
            <LineCell
                id={`entry-line-debit-${index}`}
                text={money.text(line.debit ?? 0)}
                className="w-28 items-end"
            />
            <LineCell
                id={`entry-line-credit-${index}`}
                text={money.text(line.credit ?? 0)}
                className="w-28 items-end"
            />
            <LineCell
                id={`entry-line-memo-${index}`}
                text={line.memo ?? ''}
                className="min-w-0 flex-[2]"
            />
        </View>
    )
}

function SideMarker({ isVisible, label }: { isVisible: boolean; label: string }) {
    if (!isVisible) return null
    return <Text className="text-xs text-muted-foreground">{label}</Text>
}

function LineCard({ line, index, account, money }: LineViewProps) {
    const debit = line.debit ?? 0
    const credit = line.credit ?? 0
    return (
        <View testID={`entry-line-${index}`} className="gap-0.5 border-b border-border px-4 py-2">
            <View className="flex-row items-center justify-between gap-3">
                <LineCell
                    id={`entry-line-account-${index}`}
                    text={account}
                    className="min-w-0 flex-1"
                />
                <View className="flex-row items-baseline gap-1">
                    <LineCell
                        id={`entry-line-debit-${index}`}
                        text={money.text(debit)}
                        className=""
                    />
                    <LineCell
                        id={`entry-line-credit-${index}`}
                        text={money.text(credit)}
                        className=""
                    />
                    <SideMarker isVisible={debit !== 0} label="Dr" />
                    <SideMarker isVisible={credit !== 0} label="Cr" />
                </View>
            </View>
            <Text testID={`entry-line-memo-${index}`} className="text-xs text-muted-foreground">
                {line.memo}
            </Text>
        </View>
    )
}

function Heading({ label, className }: { label: string; className: string }) {
    return (
        <View className={className}>
            <Text className="text-xs font-semibold uppercase text-muted-foreground">{label}</Text>
        </View>
    )
}

function HeadingRow({ isVisible }: { isVisible: boolean }) {
    if (!isVisible) return null
    return (
        <View className="flex-row items-center gap-2 border-b border-border px-4 py-1">
            <Heading label="Account" className="min-w-0 flex-[3]" />
            <Heading label="Debit" className="w-28 items-end" />
            <Heading label="Credit" className="w-28 items-end" />
            <Heading label="Memo" className="min-w-0 flex-[2]" />
        </View>
    )
}

function Lines({ lines, money }: { lines: EntryLine[]; money: EntryMoney }) {
    const isWide = useBreakpoint() !== 'mobile'
    const { accounts } = useAccounts()
    const names = new Map(accounts.map(account => [account.id, accountLabel(account)]))
    const Line = isWide ? LineRow : LineCard
    const rows = lines.map((line, index) => (
        <Line
            key={line.id}
            line={line}
            index={index}
            account={names.get(line.account) ?? ''}
            money={money}
        />
    ))
    return (
        <View testID="entry-lines">
            <HeadingRow isVisible={isWide} />
            {rows}
        </View>
    )
}

function Total({ id, label, value }: { id: string; label: string; value: string }) {
    return (
        <View className="flex-row gap-1">
            <Text className="text-sm text-muted-foreground">{label}</Text>
            <Text testID={`entry-total-${id}`} className="text-sm font-semibold text-foreground">
                {value}
            </Text>
        </View>
    )
}

function Totals({ lines, money }: { lines: EntryLine[]; money: EntryMoney }) {
    const debits = lines.reduce((sum, line) => sum + (line.debit ?? 0), 0)
    const credits = lines.reduce((sum, line) => sum + (line.credit ?? 0), 0)
    return (
        <View
            testID="entry-totals"
            className="flex-row flex-wrap items-center justify-end gap-x-6 gap-y-1 border-t border-border bg-surface-secondary px-4 py-2"
        >
            <Total id="debits" label="Debits" value={money.show(debits)} />
            <Total id="credits" label="Credits" value={money.show(credits)} />
        </View>
    )
}

// A phone has no room for each button: its "More" holds the reversal and the void
function Actions({ model }: { model: Model }) {
    const isWide = useBreakpoint() !== 'mobile'
    const { edit, voidEntry, reverse } = model
    if (!edit && !voidEntry && !reverse) return null
    return (
        <View
            testID="entry-actions"
            className="flex-row flex-wrap items-center justify-end gap-2 border-t border-border px-4 py-2"
        >
            <WideAction isVisible={isWide} label="Void" testID="entry-void" onPress={voidEntry} />
            <WideAction
                isVisible={isWide}
                label="Reverse"
                testID="entry-reverse"
                onPress={reverse}
            />
            <MoreActions isVisible={!isWide} reverse={reverse} voidEntry={voidEntry} />
            <EditButton onPress={edit} />
        </View>
    )
}

function EditButton({ onPress }: { onPress?: () => void }) {
    if (!onPress) return null
    return (
        <Button testID="entry-edit" size="sm" onPress={onPress}>
            <ButtonText>Edit</ButtonText>
        </Button>
    )
}

function WideAction({
    isVisible,
    label,
    testID,
    onPress,
}: {
    isVisible: boolean
    label: string
    testID: string
    onPress?: () => void
}) {
    if (!isVisible || !onPress) return null
    return (
        <Button testID={testID} variant="outline" size="sm" onPress={onPress}>
            <ButtonText>{label}</ButtonText>
        </Button>
    )
}

function MoreActions({
    isVisible,
    reverse,
    voidEntry,
}: {
    isVisible: boolean
    reverse?: () => void
    voidEntry?: () => void
}) {
    if (!isVisible || (!reverse && !voidEntry)) return null
    const trigger = (
        <Button testID="entry-more" variant="outline" size="sm">
            <ButtonText>More</ButtonText>
        </Button>
    )
    return (
        <Menu title="More" placement="top-end" trigger={trigger}>
            <MoreItem label="Reverse" onSelect={reverse} />
            <MoreItem label="Void" isDestructive onSelect={voidEntry} />
        </Menu>
    )
}

function MoreItem({
    label,
    isDestructive = false,
    onSelect,
}: {
    label: string
    isDestructive?: boolean
    onSelect?: () => void
}) {
    if (!onSelect) return null
    return <Menu.Item label={label} isDestructive={isDestructive} onSelect={onSelect} />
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

function ReadPage(props: ReadViewProps) {
    const { entry, lines, money } = props
    const model = useReadModel(props)
    const back = useEntryBack()
    useReadViewKeys({ edit: model.edit, void: model.voidEntry, reverse: model.reverse })
    const title = entry.number ? `Journal entry ${entryNumberText(entry)}` : 'Journal entry'
    const total = (
        <Text testID="entry-big-total" className="shrink-0 text-xl font-semibold text-foreground">
            {money.show(entry.total ?? 0)}
        </Text>
    )
    return (
        <View testID="entry-read-only" className="min-w-0 flex-1 bg-background">
            <EntryHeader
                title={title}
                back={back}
                badge={<EntryStatusBadge status={entry.status} />}
                total={total}
            />
            <ScrollView className="flex-1" contentContainerClassName="gap-4 py-4">
                <Fields entry={entry} model={model} />
                <Lines lines={lines} money={money} />
            </ScrollView>
            <Totals lines={lines} money={money} />
            <Actions model={model} />
            <EntryDialogs
                target={model.dialog}
                onClose={() => model.setDialog(null)}
                onReversed={model.openEntry}
            />
        </View>
    )
}
