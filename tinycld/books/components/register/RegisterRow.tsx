import { useStore } from '@tinycld/core/lib/pocketbase'
import type { Ref } from 'react'
import { Pressable, Text, View, type ViewInstance } from 'react-native'
import { useBookRecord } from '../../hooks/useBookRecord'
import { amountText, balanceText, balanceTone } from '../../lib/money'
import { lineStatusTone } from '../../lib/reconcile-status'
import type { RegisterLine } from '../../lib/register'
import {
    ACCOUNT_CELL_STYLE,
    AMOUNT_CELL_STYLE,
    BALANCE_CELL_STYLE,
    DATE_CELL_STYLE,
    MEMO_CELL_STYLE,
    REF_CELL_STYLE,
    STATUS_CELL_STYLE,
    TYPE_CELL_STYLE,
} from '../../lib/register-layout'
import { formatDay } from '../../lib/register-range'

// Header and rows share these (lib/register-layout.ts). Memo then Account take the free space;
// the Status and amount columns never shrink. Below the table's minimum width the register
// draws cards.
export {
    ACCOUNT_CELL_STYLE,
    AMOUNT_CELL_STYLE,
    BALANCE_CELL_STYLE,
    DATE_CELL_STYLE,
    MEMO_CELL_STYLE,
    REF_CELL_STYLE,
    STATUS_CELL_STYLE,
    TYPE_CELL_STYLE,
}
export const ROW_HEIGHT = 44

// Its `gap-2` and `px-4` are REGISTER_ROW_GAP and REGISTER_ROW_PADDING (lib/register-layout.ts).
export const ROW_CLASS = 'flex-row items-center gap-2 border-b border-border px-4'

function VoidLabel({ isVisible }: { isVisible: boolean }) {
    if (!isVisible) return null
    return <Text className="ml-2 text-xs text-muted-foreground">Void</Text>
}

export function useAccountName(accountId: string | null) {
    const [accountsCollection] = useStore('books_accounts')
    const { record } = useBookRecord(accountsCollection, accountId)
    return record?.name ?? ''
}

function OtherAccountName({
    accountId,
    className,
}: {
    accountId: string | null
    className: string
}) {
    const name = useAccountName(accountId)
    return (
        <Text numberOfLines={1} className={className}>
            {name}
        </Text>
    )
}

function AccountCell({ row }: { row: RegisterLine }) {
    if (row.isSplit) {
        return (
            <Text numberOfLines={1} className="text-sm text-foreground">
                -Split-
            </Text>
        )
    }
    return <OtherAccountName accountId={row.otherAccountId} className="text-sm text-foreground" />
}

interface RegisterRowProps {
    row: RegisterLine
    currency: string
    onOpenEntry: (entryId: string) => void
    isSelected: boolean
    itemRef?: Ref<ViewInstance>
}

export function RegisterRow({ row, currency, onOpenEntry, isSelected, itemRef }: RegisterRowProps) {
    const bg = isSelected ? 'bg-accent' : 'bg-background'
    const cellId = (column: string) => `register-cell-${column}-${row.id}`
    const onPress = () => onOpenEntry(row.entryId)
    const statusTone = lineStatusTone(row.reconcileWord)
    return (
        <Pressable
            ref={itemRef}
            testID={`register-row-${row.id}`}
            accessibilityRole="button"
            onPress={onPress}
            className={`${ROW_CLASS} ${bg}`}
            style={{ minHeight: ROW_HEIGHT }}
        >
            <View testID={cellId('date')} style={DATE_CELL_STYLE}>
                <Text className="text-sm text-foreground">{formatDay(row.date)}</Text>
            </View>
            <View testID={cellId('ref')} style={REF_CELL_STYLE}>
                <Text numberOfLines={1} className="text-sm text-muted-foreground">
                    {row.number}
                </Text>
            </View>
            <View
                testID={cellId('type')}
                className="min-w-0 flex-row items-center"
                style={TYPE_CELL_STYLE}
            >
                <Text numberOfLines={1} className="shrink text-sm text-foreground">
                    {row.typeLabel}
                </Text>
                <VoidLabel isVisible={row.isVoid} />
            </View>
            <View testID={cellId('memo')} className="min-w-0" style={MEMO_CELL_STYLE}>
                <Text numberOfLines={1} className="text-sm text-foreground">
                    {row.memo}
                </Text>
            </View>
            <View testID={cellId('account')} className="min-w-0" style={ACCOUNT_CELL_STYLE}>
                <AccountCell row={row} />
            </View>
            {/* The row's full height, so a line with no word still has a drawn (empty) cell. */}
            <View
                testID={cellId('status')}
                className="self-stretch justify-center"
                style={STATUS_CELL_STYLE}
            >
                <Text numberOfLines={1} className={`text-xs ${statusTone}`}>
                    {row.reconcileWord}
                </Text>
            </View>
            <View testID={cellId('debit')} className="items-end" style={AMOUNT_CELL_STYLE}>
                <Text className="text-right text-sm text-foreground">
                    {amountText(row.debit, currency)}
                </Text>
            </View>
            <View testID={cellId('credit')} className="items-end" style={AMOUNT_CELL_STYLE}>
                <Text className="text-right text-sm text-foreground">
                    {amountText(row.credit, currency)}
                </Text>
            </View>
            <View testID={cellId('balance')} className="items-end" style={BALANCE_CELL_STYLE}>
                <Text className={`text-right text-sm font-medium ${balanceTone(row.balance)}`}>
                    {balanceText(row.balance, currency)}
                </Text>
            </View>
        </Pressable>
    )
}
