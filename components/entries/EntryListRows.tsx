// The rows of the list: a table where its columns fit, else cards
import { FlashList } from '@shopify/flash-list'
import { useNextPageWait } from '@tinycld/core/client/lib/use-next-page-wait'
import { Button, ButtonText } from '@tinycld/core/client/ui/button'
import { Text, View } from 'react-native'
import type { useEntryList } from '../../hooks/use-entry-list'
import { MOST_FOUND } from '../../hooks/use-entry-list'
import { useNow } from '../../hooks/use-now'
import { autoReversalOverdueAt } from '../../shared/entry-display'
import { FullWidthCell } from '../FullWidthCell'
import { COLUMNS, EntryCard, EntryRow } from './EntryListItem'

/** Below this width the columns do not fit */
export const ENTRY_LIST_TABLE_MIN_WIDTH = 760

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
        <View className="flex-row items-center gap-2 border-b border-border px-4 py-2">
            <Heading label="Date" className={COLUMNS.date} />
            <Heading label="No." className={COLUMNS.number} />
            <Heading label="Type" className={COLUMNS.type} />
            <Heading label="Memo" className={COLUMNS.memo} />
            <Heading label="Status" className={COLUMNS.status} />
            <Heading label="Total" className={COLUMNS.total} />
            <View className={COLUMNS.menu} />
        </View>
    )
}

function NextPage({ list }: { list: ReturnType<typeof useEntryList> }) {
    const wait = useNextPageWait(list.isLoadingMore)
    return (
        <View>
            <NextPageText text={wait} />
            <NextPageFailure isVisible={list.isNextFailed} onRetry={list.loadMore} />
            <CutNotice isVisible={list.isCut} />
        </View>
    )
}

function NextPageText({ text }: { text: string | null }) {
    if (text === null) return null
    return (
        <Text role="status" className="px-4 py-3 text-center text-sm text-muted-foreground">
            {text}
        </Text>
    )
}

function NextPageFailure({ isVisible, onRetry }: { isVisible: boolean; onRetry: () => void }) {
    if (!isVisible) return null
    return (
        <View className="flex-row flex-wrap items-center justify-center gap-2 py-3">
            <Text role="alert" className="text-sm text-muted-foreground">
                More entries did not load.
            </Text>
            <Button variant="outline" size="sm" onPress={onRetry}>
                <ButtonText>Retry</ButtonText>
            </Button>
        </View>
    )
}

function CutNotice({ isVisible }: { isVisible: boolean }) {
    if (!isVisible) return null
    return (
        <Text
            testID="entries-search-cut"
            role="status"
            className="px-4 py-3 text-center text-sm text-muted-foreground"
        >
            {`The list shows the first ${MOST_FOUND} results. Type more to narrow them.`}
        </Text>
    )
}

// The region stays mounted, so that a screen reader hears its text come. It lies over the rows, which do not move
function Searching({ isVisible }: { isVisible: boolean }) {
    const text = isVisible ? (
        <Text
            testID="entries-searching"
            className="self-center rounded-md border border-border bg-surface px-3 py-1 text-sm text-foreground"
        >
            Searching…
        </Text>
    ) : null
    return (
        <View
            role="status"
            accessibilityLiveRegion="polite"
            pointerEvents="none"
            className="absolute left-0 right-0 top-2"
        >
            {text}
        </View>
    )
}

interface EntryListRowsProps {
    list: ReturnType<typeof useEntryList>
    currency: string
    canWrite: boolean
    isTable: boolean
}

export function EntryListRows({ list, currency, canWrite, isTable }: EntryListRowsProps) {
    const now = useNow(list.rows.flatMap(entry => autoReversalOverdueAt(entry) ?? []))
    const Item = isTable ? EntryRow : EntryCard
    const loadNextPage = () => {
        if (list.hasMore && !list.isLoadingMore && !list.isNextFailed) list.loadMore()
    }
    return (
        <View testID={isTable ? 'entries-table' : 'entries-cards'} className="min-h-0 flex-1">
            <HeadingRow isVisible={isTable} />
            <View className="min-h-0 flex-1">
                <View
                    testID="entries-results"
                    // Rows of the text before are no results: dimmed, and not read
                    aria-busy={list.isSearching}
                    aria-hidden={list.isSearching}
                    className={`min-h-0 flex-1 ${list.isSearching ? 'opacity-40' : ''}`}
                >
                    <FlashList
                        key={isTable ? 'table' : 'cards'}
                        testID="entries-list"
                        CellRendererComponent={FullWidthCell}
                        data={list.rows}
                        extraData={`${canWrite}:${now}:${currency}`}
                        keyExtractor={entry => entry.id}
                        onEndReached={loadNextPage}
                        onEndReachedThreshold={1}
                        ListFooterComponent={<NextPage list={list} />}
                        renderItem={({ item }) => (
                            <Item entry={item} currency={currency} canWrite={canWrite} now={now} />
                        )}
                    />
                </View>
                <Searching isVisible={list.isSearching} />
            </View>
        </View>
    )
}
