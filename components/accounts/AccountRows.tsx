// The rows of the chart: a table where it has the width for one, else cards. No list of it scrolls sideways
import { pressedA11y, selectedA11y } from '@tinycld/core/client/lib/a11y-state'
import { useThemeColor } from '@tinycld/core/client/lib/use-app-theme'
import { PressableChoice } from '@tinycld/core/client/ui/choice'
import { ArrowDown, ArrowUp, Check, ChevronDown, ChevronRight } from 'lucide-react-native'
import { type KeyDownEvent, Pressable, Text, View } from 'react-native'
import type { AccountActions } from '../../hooks/use-account-actions'
import type { AccountTree, TreeRowView } from '../../hooks/use-account-tree'
import type { Account } from '../../hooks/use-accounts'
import { accountDisplay, balanceText, balanceTone, GROUP_LABELS } from '../../lib/account-display'
import type { SortKey } from '../../shared/account-tree'
import { useAccountsUiStore } from '../../stores/accounts-ui-store'
import { AccountRowMenu } from './AccountRowMenu'

/** Below this width of the list, the minimum widths of the columns do not fit */
export const TABLE_MIN_WIDTH = 512

const INDENT = 20
const CARD_INDENT = 12

interface RowProps {
    row: TreeRowView
    tree: AccountTree
    actions: AccountActions
    canWrite: boolean
    isTable: boolean
}

function useRow(account: Account) {
    const openEdit = useAccountsUiStore(s => s.openEdit)
    const isOpen = useAccountsUiStore(s => s.target?.mode === 'edit' && s.target.id === account.id)
    const open = () => openEdit(account.id)
    // The Pressable of React Native Web takes Space only for a button
    const onKeyDown = (event: KeyDownEvent) => {
        if (event.nativeEvent.key !== ' ' || event.target !== event.currentTarget) return
        event.preventDefault()
        open()
    }
    const dim = account.inactive ? 'opacity-60' : ''
    return { open, onKeyDown, dim, a11y: selectedA11y(isOpen) }
}

interface AccountOf {
    account: Account
}

function SelectBox({ account, tree, canWrite }: AccountOf & Pick<RowProps, 'tree' | 'canWrite'>) {
    const color = useThemeColor('primary-foreground')
    if (!canWrite) return null
    const isChecked = tree.ticked.has(account.id)
    const fill = isChecked ? 'bg-primary border-primary' : 'bg-background border-border'
    const mark = isChecked ? <Check size={14} color={color} /> : null
    return (
        <PressableChoice
            kind="checkbox"
            isChecked={isChecked}
            testID={`account-select-${account.id}`}
            accessibilityLabel={`Select ${account.name}`}
            onPress={() => tree.toggleTicked(account.id)}
            className="size-11 items-center justify-center"
        >
            <View className={`size-5 items-center justify-center rounded border ${fill}`}>
                {mark}
            </View>
        </PressableChoice>
    )
}

function Caret({ row, tree }: Pick<RowProps, 'row' | 'tree'>) {
    const color = useThemeColor('muted-foreground')
    const { account } = row.node
    if (!row.hasChildren) return <View className="w-7" />
    const Icon = row.isCollapsed ? ChevronRight : ChevronDown
    const verb = row.isCollapsed ? 'Expand' : 'Collapse'
    return (
        <Pressable
            testID={`account-caret-${account.id}`}
            accessibilityRole="button"
            accessibilityLabel={`${verb} ${account.name}`}
            aria-expanded={!row.isCollapsed}
            onPress={event => {
                event.stopPropagation()
                tree.toggleCollapsed(account.id)
            }}
            className="size-7 items-center justify-center"
        >
            <Icon size={16} color={color} />
        </Pressable>
    )
}

function Name({ account }: AccountOf) {
    return (
        <View className="min-w-0 flex-1 flex-row flex-wrap items-baseline gap-x-2">
            <Text className="text-xs text-muted-foreground">{account.number}</Text>
            <Text className="shrink text-sm text-foreground">{account.name}</Text>
            <InactiveTag isVisible={account.inactive} />
        </View>
    )
}

function InactiveTag({ isVisible }: { isVisible: boolean }) {
    if (!isVisible) return null
    return <Text className="text-xs italic text-muted-foreground">Inactive</Text>
}

function Balance({ row }: Pick<RowProps, 'row'>) {
    const { account } = row.node
    return (
        <View className="items-end">
            <Text
                className={`text-sm ${balanceTone(row.balance)}`}
                testID={`account-balance-${account.id}`}
            >
                {balanceText(row.balance, account.currency)}
            </Text>
            <RollupNote isVisible={row.showsRollup} />
        </View>
    )
}

function RollupNote({ isVisible }: { isVisible: boolean }) {
    if (!isVisible) return null
    return <Text className="text-xs text-muted-foreground">incl. sub-accounts</Text>
}

function Type({ account }: AccountOf) {
    const { typeLabel, group } = accountDisplay(account.type, account.detail_type)
    return (
        <View className="flex-row flex-wrap items-center gap-1">
            <Text className="text-sm text-foreground">{typeLabel}</Text>
            <GroupChip label={group ? GROUP_LABELS[group].one : ''} />
        </View>
    )
}

function GroupChip({ label }: { label: string }) {
    if (label === '') return null
    return <Text className="rounded bg-muted px-1.5 text-xs text-muted-foreground">{label}</Text>
}

// One tree of elements for the row and the card, with other classes: a change of the width must not mount a row again,
// which loses the focus that it has
const LAYOUTS = {
    table: {
        row: 'flex-row items-center gap-2 border-b border-border py-1 hover:bg-accent',
        select: 'w-11',
        body: 'flex-1 flex-row items-center gap-2',
        name: 'min-w-[120px] flex-[3] flex-row items-center gap-1',
        type: 'w-[210px] min-w-[80px] shrink',
        detail: 'min-w-[72px] flex-[2] text-sm text-muted-foreground',
        balance: 'w-28 min-w-[104px]',
        menu: 'w-11',
    },
    card: {
        row: 'flex-row items-start gap-1 rounded-lg border border-border p-2',
        select: '',
        body: 'min-w-0 flex-1 gap-1',
        name: 'flex-row items-start gap-1',
        type: 'pl-8',
        detail: 'pl-8 text-xs text-muted-foreground',
        balance: '',
        menu: '',
    },
}

function Row({ row, tree, actions, canWrite, isTable }: RowProps) {
    const { account, depth } = row.node
    const { open, onKeyDown, dim, a11y } = useRow(account)
    const { detailLabel } = accountDisplay(account.type, account.detail_type)
    const layout = LAYOUTS[isTable ? 'table' : 'card']
    const rowIndent = isTable ? 0 : (depth - 1) * CARD_INDENT
    const nameIndent = isTable ? (depth - 1) * INDENT : 0
    return (
        <Pressable
            testID={`account-${isTable ? 'row' : 'card'}-${account.id}`}
            role="row"
            {...a11y}
            onPress={open}
            onKeyDown={onKeyDown}
            className={`${layout.row} ${dim}`}
            style={{ marginLeft: rowIndent }}
        >
            <View className={layout.select}>
                <SelectBox account={account} tree={tree} canWrite={canWrite} />
            </View>
            <View className={layout.body}>
                <View className={layout.name} style={{ paddingLeft: nameIndent }}>
                    <Caret row={row} tree={tree} />
                    <Name account={account} />
                </View>
                <View className={layout.type}>
                    <Type account={account} />
                </View>
                <Text className={layout.detail}>{detailLabel}</Text>
            </View>
            <View className={layout.balance}>
                <Balance row={row} />
            </View>
            <View className={layout.menu}>
                <AccountRowMenu
                    account={account}
                    isVisible={canWrite}
                    isWorking={actions.isWorking}
                    onSetInactive={actions.setInactive}
                    onDelete={actions.dismissError}
                />
            </View>
        </Pressable>
    )
}

function SortButton({
    label,
    column,
    tree,
}: {
    label: string
    column: SortKey
    tree: AccountTree
}) {
    const color = useThemeColor('muted-foreground')
    const isSorted = tree.sort.key === column
    const Arrow = tree.sort.direction === 'asc' ? ArrowUp : ArrowDown
    const arrow = isSorted ? <Arrow size={12} color={color} /> : null
    return (
        <Pressable
            accessibilityRole="button"
            {...pressedA11y(isSorted)}
            onPress={() => tree.sortBy(column)}
            className="min-h-11 flex-row items-center gap-1"
        >
            <Text className="text-xs font-semibold text-muted-foreground">{label}</Text>
            {arrow}
        </Pressable>
    )
}

function TableHeader({ tree, isVisible }: { tree: AccountTree; isVisible: boolean }) {
    if (!isVisible) return null
    return (
        <View className="flex-row items-center gap-2 border-b border-border">
            <View className="w-11" />
            <View className="flex-1 flex-row items-center gap-2">
                <View className="min-w-[120px] flex-[3]">
                    <SortButton label="Name" column="name" tree={tree} />
                </View>
                <View className="w-[210px] min-w-[80px] shrink">
                    <SortButton label="Type" column="type" tree={tree} />
                </View>
                <Text className="min-w-[72px] flex-[2] text-xs font-semibold text-muted-foreground">
                    Detail type
                </Text>
            </View>
            <View className="w-28 min-w-[104px] items-end">
                <SortButton label="Balance" column="balance" tree={tree} />
            </View>
            <View className="w-11" />
        </View>
    )
}

interface AccountRowsProps {
    tree: AccountTree
    actions: AccountActions
    canWrite: boolean
    isTable: boolean
}

export function AccountRows({ tree, actions, canWrite, isTable }: AccountRowsProps) {
    const rows = tree.rows.map(row => (
        <Row
            key={row.node.account.id}
            row={row}
            tree={tree}
            actions={actions}
            canWrite={canWrite}
            isTable={isTable}
        />
    ))
    // The header is null in the place of the first child, so the rows keep theirs
    return (
        <View testID={isTable ? 'account-table' : undefined} className={isTable ? '' : 'gap-2'}>
            <TableHeader tree={tree} isVisible={isTable} />
            {rows}
        </View>
    )
}
