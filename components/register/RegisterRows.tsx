// The lines of a register: a table where it has the width for one, else cards. No list of it scrolls sideways
import { FlashList, type FlashListRef } from '@shopify/flash-list'
import { LoadingState } from '@tinycld/core/client/components/LoadingState'
import { selectedA11y } from '@tinycld/core/client/lib/a11y-state'
import { useThemeColor } from '@tinycld/core/client/lib/use-app-theme'
import { useNextPageWait } from '@tinycld/core/client/lib/use-next-page-wait'
import { Button, ButtonText } from '@tinycld/core/client/ui/button'
import { formatMoney } from '@tinycld/core/shared/lib/money'
import { ArrowDown, ArrowUp } from 'lucide-react-native'
import { useEffect, useRef } from 'react'
import { type KeyDownEvent, Pressable, Text, View, type ViewProps } from 'react-native'
import type { RegisterModel, RegisterRow } from '../../hooks/use-register'
import { balanceText, balanceTone } from '../../lib/account-display'
import { formatDay, type RegisterOrder } from '../../shared/register'
import { useRegisterStore } from '../../stores/register-store'

/** Below this width of the list, the minimum widths of the columns do not fit */
export const REGISTER_TABLE_MIN_WIDTH = 820

// One tree of elements for the row and the card, with other classes: a change of the width must not mount a row again,
// which loses the focus that it has
const LAYOUTS = {
    table: {
        row: 'min-h-11 flex-row items-center gap-2 border-b border-border px-4 hover:bg-accent',
        // Columns that do not fit for a moment, before the cards come, are cut and do not cover the amounts
        main: 'min-w-0 flex-1 flex-row items-center gap-2 overflow-hidden',
        meta: 'flex-row items-center gap-2',
        date: 'w-24 text-sm text-foreground',
        number: 'w-20 text-sm text-muted-foreground',
        type: 'w-[150px] min-w-[72px] shrink flex-row items-center gap-2',
        memo: 'min-w-[88px] flex-[3] text-sm text-foreground',
        account: 'min-w-[72px] flex-[2] text-sm text-foreground',
        side: 'flex-row items-center gap-2',
        amount: 'w-[104px] text-right text-sm text-foreground',
        balance: 'w-[116px] text-right text-sm font-medium',
    },
    card: {
        row: 'flex-row items-start gap-3 border-b border-border px-4 py-2',
        main: 'min-w-0 flex-1 gap-0.5',
        meta: 'flex-row items-center gap-2',
        date: 'text-xs text-muted-foreground',
        number: 'shrink text-xs text-muted-foreground',
        type: 'flex-row items-center gap-2',
        memo: 'text-sm font-medium text-foreground',
        account: 'text-xs text-muted-foreground',
        side: 'items-end gap-0.5',
        amount: 'text-right text-sm font-medium text-foreground',
        balance: 'text-right text-xs',
    },
}

type Layout = (typeof LAYOUTS)['table']

const amountText = (amount: number, currency: string) =>
    amount === 0 ? '' : formatMoney(amount, currency)

/** While the sums are read again, a balance is of the lines of before */
const toneOf = (balance: number | null, isPending: boolean) =>
    isPending ? 'text-muted-foreground' : balanceTone(balance)

interface AmountProps {
    row: RegisterRow
    side: 'debit' | 'credit'
    currency: string
    layout: Layout
    isTable: boolean
}

// A card shows only the side that has the amount, with its name
function Amount({ row, side, currency, layout, isTable }: AmountProps) {
    const text = amountText(row[side], currency)
    if (!isTable && text === '') return null
    const name = side === 'debit' ? 'Debit' : 'Credit'
    const label = isTable ? null : (
        <Text className="text-right text-xs text-muted-foreground">{name}</Text>
    )
    return (
        <View role="cell">
            <Text className={layout.amount} testID={`register-cell-${side}-${row.id}`}>
                {text}
            </Text>
            {label}
        </View>
    )
}

function VoidLabel({ isVisible }: { isVisible: boolean }) {
    if (!isVisible) return null
    return <Text className="text-xs text-muted-foreground">Void</Text>
}

interface RowProps {
    row: RegisterRow
    currency: string
    isTable: boolean
    isSelected: boolean
    isPending: boolean
    onOpen: (entryId: string) => void
}

function Line({ row, currency, isTable, isSelected, isPending, onOpen }: RowProps) {
    const layout = LAYOUTS[isTable ? 'table' : 'card']
    const cell = (column: string) => `register-cell-${column}-${row.id}`
    const open = () => onOpen(row.entryId)
    // The Pressable of React Native Web takes Space only for a button
    const onKeyDown = (event: KeyDownEvent) => {
        if (event.nativeEvent.key !== ' ' || event.target !== event.currentTarget) return
        event.preventDefault()
        open()
    }
    const amount = { row, currency, layout, isTable }
    return (
        <Pressable
            testID={`register-${isTable ? 'row' : 'card'}-${row.id}`}
            // The card too: React Native Web makes a `button` element of that role, which would mount the line again
            role="row"
            {...selectedA11y(isSelected)}
            onPress={open}
            onKeyDown={onKeyDown}
            className={`${layout.row} ${isSelected ? 'bg-accent' : 'bg-background'}`}
        >
            <View className={layout.main}>
                <View className={layout.meta}>
                    <Text role="cell" className={layout.date} testID={cell('date')}>
                        {formatDay(row.date)}
                    </Text>
                    <Text
                        role="cell"
                        numberOfLines={1}
                        className={layout.number}
                        testID={cell('ref')}
                    >
                        {row.number}
                    </Text>
                </View>
                <View role="cell" className={layout.type} testID={cell('type')}>
                    <Text numberOfLines={1} className="shrink text-sm text-foreground">
                        {row.typeLabel}
                    </Text>
                    <VoidLabel isVisible={row.isVoid} />
                </View>
                <Text
                    role="cell"
                    numberOfLines={isTable ? 1 : 2}
                    className={layout.memo}
                    testID={cell('memo')}
                >
                    {row.memo}
                </Text>
                <Text
                    role="cell"
                    numberOfLines={1}
                    className={layout.account}
                    testID={cell('account')}
                >
                    {row.accountName}
                </Text>
            </View>
            <View className={layout.side}>
                <Amount side="debit" {...amount} />
                <Amount side="credit" {...amount} />
                <Text
                    role="cell"
                    className={`${layout.balance} ${toneOf(row.balance, isPending)}`}
                    testID={cell('balance')}
                >
                    {balanceText(row.balance, currency)}
                </Text>
            </View>
        </Pressable>
    )
}

interface OpeningProps {
    balance: number | null
    currency: string
    isTable: boolean
    isPending: boolean
}

function Opening({ balance, currency, isTable, isPending }: OpeningProps) {
    return (
        <View
            role="row"
            testID={`register-opening-${isTable ? 'row' : 'card'}`}
            className="min-h-11 flex-row items-center justify-between gap-3 border-b border-border px-4"
        >
            <Text role="cell" className="text-sm italic text-muted-foreground">
                Opening balance
            </Text>
            <Text
                role="cell"
                className={`text-right text-sm font-medium ${toneOf(balance, isPending)}`}
            >
                {balanceText(balance, currency)}
            </Text>
        </View>
    )
}

const HEADING = 'text-xs font-semibold uppercase text-muted-foreground'

interface HeadingProps {
    label: string
    className: string
    isVisible: boolean
}

function Heading({ label, className, isVisible }: HeadingProps) {
    if (!isVisible) return null
    return (
        <Text role="columnheader" className={`${HEADING} ${className}`}>
            {label}
        </Text>
    )
}

const ORDER_LABELS: Record<RegisterOrder, string> = {
    newest: 'Newest first',
    oldest: 'Oldest first',
}

// One element for the button of the order in both layouts, so a change of the width leaves the focus on it
const HEADING_LAYOUTS = {
    table: {
        row: 'flex-row items-center gap-2 border-b border-border px-4',
        main: 'min-w-0 flex-1 flex-row items-center gap-2 overflow-hidden',
        button: 'min-h-11 w-24 flex-row items-center gap-1',
        text: HEADING,
    },
    card: {
        row: 'flex-row justify-end border-b border-border px-4',
        main: '',
        button: 'min-h-11 flex-row items-center gap-1 px-3',
        text: 'text-sm font-medium text-foreground',
    },
}

interface HeadingRowProps {
    order: RegisterOrder
    onToggleOrder: () => void
    isTable: boolean
}

// A card list has no columns, so its row has only the button of the order, with the order as its text
function HeadingRow({ order, onToggleOrder, isTable }: HeadingRowProps) {
    const color = useThemeColor('muted-foreground')
    const layout = HEADING_LAYOUTS[isTable ? 'table' : 'card']
    const Arrow = order === 'newest' ? ArrowDown : ArrowUp
    const text = isTable ? 'Date' : ORDER_LABELS[order]
    return (
        <View role="row" className={layout.row}>
            <View className={layout.main}>
                <View className="flex-row items-center gap-2">
                    <View role={isTable ? 'columnheader' : 'cell'}>
                        <Pressable
                            testID="register-sort-date"
                            accessibilityRole="button"
                            accessibilityLabel={`Sort by date: ${ORDER_LABELS[order]}`}
                            onPress={onToggleOrder}
                            className={layout.button}
                        >
                            <Text className={layout.text}>{text}</Text>
                            <Arrow size={12} color={color} />
                        </Pressable>
                    </View>
                    <Heading label="Ref no." className="w-20" isVisible={isTable} />
                </View>
                <Heading
                    label="Type"
                    className="w-[150px] min-w-[72px] shrink"
                    isVisible={isTable}
                />
                <Heading label="Memo" className="min-w-[88px] flex-[3]" isVisible={isTable} />
                <Heading label="Account" className="min-w-[72px] flex-[2]" isVisible={isTable} />
            </View>
            <View className="flex-row items-center gap-2">
                <Heading label="Debit" className="w-[104px] text-right" isVisible={isTable} />
                <Heading label="Credit" className="w-[104px] text-right" isVisible={isTable} />
                <Heading label="Balance" className="w-[116px] text-right" isVisible={isTable} />
            </View>
        </View>
    )
}

function NextPageWait({ isLoading }: { isLoading: boolean }) {
    const text = useNextPageWait(isLoading)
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
                More transactions did not load.
            </Text>
            <Button variant="outline" size="sm" onPress={onRetry}>
                <ButtonText>Retry</ButtonText>
            </Button>
        </View>
    )
}

const FULL_WIDTH = { width: '100%' as const }

// FlashList gives each item a width in pixels and corrects it a pass after the list changed its width: for that pass a
// row or a card of the old width runs out of the window. The width of the list itself is right at each moment
function FullWidthCell({ style, ...props }: ViewProps) {
    return <View {...props} style={[style, FULL_WIDTH]} />
}

type Item = { id: string; row: RegisterRow | null }

const OPENING: Item = { id: 'opening', row: null }

// The opening balance is before each line: last when the newest line is on top
function itemsOf(rows: RegisterRow[], showOpening: boolean, order: RegisterOrder): Item[] {
    const items = rows.map(row => ({ id: row.id, row }))
    if (!showOpening) return items
    return order === 'newest' ? [...items, OPENING] : [OPENING, ...items]
}

/** A change between table and cards keeps the opened entry in view. */
function useKeepInView(items: Item[], isTable: boolean) {
    const list = useRef<FlashListRef<Item>>(null)
    const latest = useRef(items)
    latest.current = items
    // biome's rule of the dependencies: the list moves only at a change of the layout
    const shownLayout = useRef(isTable)
    useEffect(() => {
        if (shownLayout.current === isTable) return
        shownLayout.current = isTable
        const anchor = useRegisterStore.getState().anchor?.entryId
        const index = latest.current.findIndex(item => item.row?.entryId === anchor)
        if (index >= 0) void list.current?.scrollToIndex({ index, viewPosition: 0.5 })
    }, [isTable])
    return list
}

export function RegisterRows({ model, isTable }: { model: RegisterModel; isTable: boolean }) {
    const selected = useRegisterStore(s => s.selected)
    const openEntry = useRegisterStore(s => s.openEntry)
    const selectedId = selected?.accountId === model.accountId ? selected.entryId : null
    const items = itemsOf(model.rows, model.showOpeningRow, model.order)
    const list = useKeepInView(items, isTable)
    const { lines, isSumsPending } = model
    const loadNextPage = () => {
        if (lines.hasMore && !lines.isLoadingMore && !lines.isNextFailed) lines.loadMore()
    }
    const onOpen = (entryId: string) => openEntry(model.accountId, entryId)
    // The heading stays while a new order loads: the focus is on its button
    const body = model.isListLoading ? (
        <View testID="register-loading" className="flex-1">
            <LoadingState />
        </View>
    ) : (
        <FlashList
            ref={list}
            // A new order is a new list, which starts at its top
            key={model.order}
            testID="register-list"
            CellRendererComponent={FullWidthCell}
            data={items}
            extraData={`${isTable}:${selectedId}:${isSumsPending}`}
            keyExtractor={item => item.id}
            onEndReached={loadNextPage}
            onEndReachedThreshold={1}
            ListFooterComponent={
                <>
                    <NextPageWait isLoading={lines.isLoadingMore} />
                    <NextPageFailure isVisible={lines.isNextFailed} onRetry={lines.loadMore} />
                </>
            }
            renderItem={({ item }) => {
                if (item.row === null) {
                    return (
                        <Opening
                            balance={model.openingBalance}
                            currency={model.currency}
                            isTable={isTable}
                            isPending={isSumsPending}
                        />
                    )
                }
                return (
                    <Line
                        // A recycled row would keep the focus of another line
                        key={item.id}
                        row={item.row}
                        currency={model.currency}
                        isTable={isTable}
                        isSelected={item.row.entryId === selectedId}
                        isPending={isSumsPending}
                        onOpen={onOpen}
                    />
                )
            }}
        />
    )
    return (
        <View
            role="table"
            testID={isTable ? 'register-table' : 'register-cards'}
            className="min-h-0 flex-1"
        >
            <HeadingRow order={model.order} onToggleOrder={model.toggleOrder} isTable={isTable} />
            {body}
        </View>
    )
}
