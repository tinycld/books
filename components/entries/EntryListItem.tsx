// One entry of the list: a row of the table, or a card
import { openPage } from '@tinycld/core/client/lib/open-page'
import { type KeyDownEvent, Pressable, Text, View } from 'react-native'
import { useBookHref } from '../../hooks/use-book'
import type { EntryListRow } from '../../hooks/use-entry-list'
import { entryActions } from '../../shared/entry-actions'
import {
    autoReversalState,
    entryNumberText,
    entryTotalText,
    OVERDUE_MARK_TEXT,
    reversesText,
} from '../../shared/entry-display'
import { entryTypeLabel, formatDay } from '../../shared/register'
import { EntryRowMenu } from './EntryRowMenu'
import { EntryStatusBadge } from './EntryStatusBadge'

export interface ItemProps {
    entry: EntryListRow
    currency: string
    canWrite: boolean
    now: number
}

// The header and the rows share these. The memo takes the free space, and no column needs a sideways scroll
export const COLUMNS = {
    date: 'w-24',
    number: 'w-16',
    type: 'w-36 min-w-[90px] shrink',
    memo: 'min-w-[120px] flex-1',
    status: 'w-24',
    total: 'w-28 items-end',
    menu: 'w-11',
} as const

function useItem({ entry, canWrite, now }: ItemProps) {
    const href = useBookHref()
    const isReversed = entry.reversals.some(row => row.status === 'posted')
    const open = () => openPage(href(`entries/${entry.id}`))
    // The Pressable of React Native Web takes Space only for a button
    const onKeyDown = (event: KeyDownEvent) => {
        if (event.nativeEvent.key !== ' ' || event.target !== event.currentTarget) return
        event.preventDefault()
        open()
    }
    return {
        open,
        onKeyDown,
        number: entryNumberText(entry),
        type: entryTypeLabel(entry.origin, entry.doc_type, ''),
        reverses: entry.reverses ? reversesText(entry.original?.number) : null,
        isOverdue: autoReversalState(entry, entry.reversals, now) === 'overdue',
        actions: entryActions({ ...entry, isReversed }, canWrite),
    }
}

function Small({ text }: { text: string | null }) {
    if (text === null) return null
    return (
        <Text numberOfLines={1} className="text-xs text-muted-foreground">
            {text}
        </Text>
    )
}

function OverdueMark({ entryId, isVisible }: { entryId: string; isVisible: boolean }) {
    if (!isVisible) return null
    return (
        <Text
            testID={`entries-overdue-${entryId}`}
            numberOfLines={1}
            className="text-xs text-danger"
        >
            {OVERDUE_MARK_TEXT}
        </Text>
    )
}

function Status({ entry }: { entry: EntryListRow }) {
    return (
        <View testID={`entries-status-${entry.id}`}>
            <EntryStatusBadge status={entry.status} />
        </View>
    )
}

export function EntryRow(props: ItemProps) {
    const { entry, currency } = props
    const item = useItem(props)
    const cellId = (column: string) => `entries-cell-${column}-${entry.id}`
    return (
        <Pressable
            testID={`entries-row-${entry.id}`}
            // Not a button: the menu in it is a button, and buttons cannot nest
            role="row"
            tabIndex={0}
            onPress={item.open}
            onKeyDown={item.onKeyDown}
            className="min-h-11 flex-row items-center gap-2 border-b border-border px-4 hover:bg-accent"
        >
            <View testID={cellId('date')} className={COLUMNS.date}>
                <Text className="text-sm text-foreground">{formatDay(entry.date)}</Text>
            </View>
            <View testID={cellId('number')} className={COLUMNS.number}>
                <Text numberOfLines={1} className="text-sm text-muted-foreground">
                    {item.number}
                </Text>
            </View>
            <View testID={cellId('type')} className={COLUMNS.type}>
                <Text numberOfLines={1} className="text-sm text-foreground">
                    {item.type}
                </Text>
                <Small text={item.reverses} />
                <OverdueMark entryId={entry.id} isVisible={item.isOverdue} />
            </View>
            <View testID={cellId('memo')} className={COLUMNS.memo}>
                <Text numberOfLines={1} className="text-sm text-foreground">
                    {entry.memo}
                </Text>
            </View>
            <View testID={cellId('status')} className={`items-start ${COLUMNS.status}`}>
                <Status entry={entry} />
            </View>
            <View testID={cellId('total')} className={COLUMNS.total}>
                <Text numberOfLines={1} className="text-sm font-medium text-foreground">
                    {entryTotalText(entry, currency)}
                </Text>
            </View>
            <View className={COLUMNS.menu}>
                <EntryRowMenu entryId={entry.id} title={item.number} actions={item.actions} />
            </View>
        </Pressable>
    )
}

export function EntryCard(props: ItemProps) {
    const { entry, currency } = props
    const item = useItem(props)
    return (
        <Pressable
            testID={`entries-card-${entry.id}`}
            role="row"
            tabIndex={0}
            onPress={item.open}
            onKeyDown={item.onKeyDown}
            className="flex-row gap-3 border-b border-border px-4 py-2"
        >
            <View className="min-w-0 flex-1 gap-0.5">
                <View className="flex-row flex-wrap items-center gap-2">
                    <Text
                        testID={`entries-cell-date-${entry.id}`}
                        className="text-xs text-muted-foreground"
                    >
                        {formatDay(entry.date)}
                    </Text>
                    <Text numberOfLines={1} className="shrink text-xs text-muted-foreground">
                        {item.number}
                    </Text>
                    <OverdueMark entryId={entry.id} isVisible={item.isOverdue} />
                </View>
                <Text
                    testID={`entries-cell-memo-${entry.id}`}
                    numberOfLines={2}
                    className="text-sm font-medium text-foreground"
                >
                    {entry.memo}
                </Text>
                <Small text={item.type} />
                <Small text={item.reverses} />
            </View>
            <View className="items-end justify-between gap-1">
                <Status entry={entry} />
                <Text
                    testID={`entries-cell-total-${entry.id}`}
                    className="text-sm font-medium text-foreground"
                >
                    {entryTotalText(entry, currency)}
                </Text>
            </View>
            <EntryRowMenu entryId={entry.id} title={item.number} actions={item.actions} />
        </Pressable>
    )
}
