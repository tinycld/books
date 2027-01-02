// The lines of a register: a table where it has the width for one, else cards. No list of it scrolls sideways
import { FlashList, type FlashListRef } from '@shopify/flash-list'
import { pressedA11y, selectedA11y } from '@tinycld/core/client/lib/a11y-state'
import { useThemeColor } from '@tinycld/core/client/lib/use-app-theme'
import { useNextPageWait } from '@tinycld/core/client/lib/use-next-page-wait'
import { Button, ButtonText } from '@tinycld/core/client/ui/button'
import { formatMoney } from '@tinycld/core/shared/lib/money'
import { ArrowDown, ArrowUp } from 'lucide-react-native'
import { useEffect, useRef } from 'react'
import { type KeyDownEvent, Pressable, Text, View } from 'react-native'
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
        main: 'min-w-0 flex-1 flex-row items-center gap-2',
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
        <View>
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
    onOpen: (entryId: string) => void
}

function Line({ row, currency, isTable, isSelected, onOpen }: RowProps) {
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
            role="row"
            {...selectedA11y(isSelected)}
            onPress={open}
            onKeyDown={onKeyDown}
            className={`${layout.row} ${isSelected ? 'bg-accent' : 'bg-background'}`}
        >
            <View className={layout.main}>
                <View className={layout.meta}>
                    <Text className={layout.date} testID={cell('date')}>
                        {formatDay(row.date)}
                    </Text>
                    <Text numberOfLines={1} className={layout.number} testID={cell('ref')}>
                        {row.number}
                    </Text>
                </View>
                <View className={layout.type} testID={cell('type')}>
                    <Text numberOfLines={1} className="shrink text-sm text-foreground">
                        {row.typeLabel}
                    </Text>
                    <VoidLabel isVisible={row.isVoid} />
                </View>
                <Text numberOfLines={isTable ? 1 : 2} className={layout.memo} testID={cell('memo')}>
                    {row.memo}
                </Text>
                <Text numberOfLines={1} className={layout.account} testID={cell('account')}>
                    {row.accountName}
                </Text>
            </View>
            <View className={layout.side}>
                <Amount side="debit" {...amount} />
                <Amount side="credit" {...amount} />
                <Text
                    className={`${layout.balance} ${balanceTone(row.balance)}`}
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
}

function Opening({ balance, currency, isTable }: OpeningProps) {
    return (
        <View
            testID={`register-opening-${isTable ? 'row' : 'card'}`}
            className="min-h-11 flex-row items-center justify-between gap-3 border-b border-border px-4"
        >
            <Text className="text-sm italic text-muted-foreground">Opening balance</Text>
            <Text className={`text-right text-sm font-medium ${balanceTone(balance)}`}>
                {balanceText(balance, currency)}
            </Text>
        </View>
    )
}

function Heading({ label, className }: { label: string; className: string }) {
    return (
        <Text className={`text-xs font-semibold uppercase text-muted-foreground ${className}`}>
            {label}
        </Text>
    )
}

interface HeadingRowProps {
    order: RegisterOrder
    onToggleOrder: () => void
    isVisible: boolean
}

function HeadingRow({ order, onToggleOrder, isVisible }: HeadingRowProps) {
    const color = useThemeColor('muted-foreground')
    if (!isVisible) return null
    const Arrow = order === 'newest' ? ArrowDown : ArrowUp
    return (
        <View className="flex-row items-center gap-2 border-b border-border px-4">
            <View className="min-w-0 flex-1 flex-row items-center gap-2">
                <View className="flex-row items-center gap-2">
                    <Pressable
                        testID="register-sort-date"
                        accessibilityRole="button"
                        accessibilityLabel="Sort by date"
                        {...pressedA11y(true)}
                        onPress={onToggleOrder}
                        className="min-h-11 w-24 flex-row items-center gap-1"
                    >
                        <Heading label="Date" className="" />
                        <Arrow size={12} color={color} />
                    </Pressable>
                    <Heading label="Ref no." className="w-20" />
                </View>
                <Heading label="Type" className="w-[150px] min-w-[72px] shrink" />
                <Heading label="Memo" className="min-w-[88px] flex-[3]" />
                <Heading label="Account" className="min-w-[72px] flex-[2]" />
            </View>
            <View className="flex-row items-center gap-2">
                <Heading label="Debit" className="w-[104px] text-right" />
                <Heading label="Credit" className="w-[104px] text-right" />
                <Heading label="Balance" className="w-[116px] text-right" />
            </View>
        </View>
    )
}

// A card list has no heading, so the order has a button of its own
function SortButton({ order, onToggleOrder, isVisible }: HeadingRowProps) {
    if (!isVisible) return null
    const label = order === 'newest' ? 'Newest first' : 'Oldest first'
    return (
        <View className="items-end border-b border-border px-4 py-1">
            <Button
                testID="register-sort-date"
                accessibilityLabel={`Sort by date: ${label}`}
                variant="ghost"
                size="sm"
                onPress={onToggleOrder}
            >
                <ButtonText>{label}</ButtonText>
            </Button>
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
    const { lines } = model
    const loadNextPage = () => {
        if (lines.hasMore && !lines.isLoadingMore && !lines.isNextFailed) lines.loadMore()
    }
    const onOpen = (entryId: string) => openEntry(model.accountId, entryId)
    return (
        <View testID={isTable ? 'register-table' : 'register-cards'} className="min-h-0 flex-1">
            <HeadingRow order={model.order} onToggleOrder={model.toggleOrder} isVisible={isTable} />
            <SortButton
                order={model.order}
                onToggleOrder={model.toggleOrder}
                isVisible={!isTable}
            />
            <FlashList
                ref={list}
                // A new order is a new list, which starts at its top
                key={model.order}
                testID="register-list"
                data={items}
                extraData={`${isTable}:${selectedId}`}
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
                            onOpen={onOpen}
                        />
                    )
                }}
            />
        </View>
    )
}
