// The list of the journal: its filters, its entries and the dialog over them
import { DocumentTitle } from '@tinycld/core/client/components/DocumentTitle'
import { LoadingState } from '@tinycld/core/client/components/LoadingState'
import { openPage } from '@tinycld/core/client/lib/open-page'
import { Button, ButtonText } from '@tinycld/core/client/ui/button'
import { useFocusEffect } from 'one'
import { useCallback, useState } from 'react'
import { type LayoutChangeEvent, Text, View } from 'react-native'
import { useBook, useBookHref } from '../../hooks/use-book'
import { useBookAccess } from '../../hooks/use-book-access'
import { useBookCurrency } from '../../hooks/use-book-currency'
import { useEntryList } from '../../hooks/use-entry-list'
import { DEFAULT_LIST_FILTERS, entryListState, isListFiltered } from '../../shared/entry-list'
import { useEntriesUiStore } from '../../stores/entries-ui-store'
import { EntryDialogs } from './EntryDialogs'
import { ENTRY_LIST_TABLE_MIN_WIDTH, EntryListRows } from './EntryListRows'
import { EntryListToolbar, NewEntryButton } from './EntryListToolbar'

function useListModel() {
    const book = useBook()
    const access = useBookAccess()
    const { currency, startMonth, isReady } = useBookCurrency()
    const stored = useEntriesUiStore(s => (s.bookId === book.id ? s.filters : DEFAULT_LIST_FILTERS))
    const setFilters = useEntriesUiStore(s => s.setFilters)
    const clearFilters = useEntriesUiStore(s => s.clearFilters)
    const list = useEntryList(stored, startMonth)
    return {
        access,
        currency,
        list,
        filters: stored,
        setFilters: (change: Partial<typeof stored>) => setFilters(book.id, change),
        clearFilters,
        state: entryListState({
            isReady: list.isReady && isReady,
            isError: list.isError,
            hasRows: list.rows.length > 0,
            isFiltered: isListFiltered(stored),
        }),
    }
}

type Model = ReturnType<typeof useListModel>

function ReadOnlyNote({ isVisible }: { isVisible: boolean }) {
    if (!isVisible) return null
    return (
        <Text className="text-center text-sm text-muted-foreground">
            Journal entries appear here once a bookkeeper creates them.
        </Text>
    )
}

/** `isTable` is null until the width is known: else a wide window shows cards for a moment */
function Body({ model, isTable }: { model: Model; isTable: boolean | null }) {
    const { state, list, access } = model
    if (state === 'loading' || isTable === null) {
        return (
            <View testID="entries-loading" className="flex-1">
                <LoadingState />
            </View>
        )
    }
    if (state === 'error') {
        return (
            <View testID="entries-error" className="items-center gap-3 p-6">
                <Text role="alert" className="text-base font-medium text-foreground">
                    Could not load journal entries
                </Text>
                <Button testID="entries-retry" variant="outline" size="sm" onPress={list.retry}>
                    <ButtonText>Retry</ButtonText>
                </Button>
            </View>
        )
    }
    if (state === 'empty') {
        return (
            <View testID="entries-empty" className="items-center gap-3 p-8">
                <Text className="text-base font-medium text-foreground">
                    No journal entries yet
                </Text>
                <NewEntryButton isVisible={access.canWrite} />
                <ReadOnlyNote isVisible={!access.canWrite} />
            </View>
        )
    }
    if (state === 'no-match') {
        return (
            <View testID="entries-no-match" className="items-center gap-3 p-8">
                <Text className="text-base font-medium text-foreground">No entries match</Text>
                <Button
                    testID="entries-clear-filters"
                    variant="outline"
                    size="sm"
                    onPress={model.clearFilters}
                >
                    <ButtonText>Clear filters</ButtonText>
                </Button>
            </View>
        )
    }
    return (
        <EntryListRows
            list={list}
            currency={model.currency}
            canWrite={access.canWrite}
            isTable={isTable}
        />
    )
}

export function EntryListScreen() {
    const model = useListModel()
    const href = useBookHref()
    const dialog = useEntriesUiStore(s => s.dialog)
    const closeDialog = useEntriesUiStore(s => s.closeDialog)
    // The store lives longer than the screen: a dialog does not wait there for the return
    useFocusEffect(useCallback(() => () => closeDialog(), [closeDialog]))
    const [width, setWidth] = useState(0)
    const measure = (event: LayoutChangeEvent) => setWidth(event.nativeEvent.layout.width)
    const isTable = width === 0 ? null : width >= ENTRY_LIST_TABLE_MIN_WIDTH
    return (
        <View testID="entries-screen" className="min-w-0 flex-1 bg-background" onLayout={measure}>
            <DocumentTitle pkg="Books" title="Journal entries" />
            <EntryListToolbar
                filters={model.filters}
                onChange={model.setFilters}
                canWrite={model.access.canWrite}
            />
            <Body model={model} isTable={isTable} />
            <EntryDialogs
                target={dialog}
                onClose={closeDialog}
                onReversed={reversal => openPage(href(`entries/${reversal}`))}
            />
        </View>
    )
}
