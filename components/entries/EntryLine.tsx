// One line of the entry form: a row of the table, or a card where the table does not fit
import { useThemeColor } from '@tinycld/core/client/lib/use-app-theme'
import { SelectInput } from '@tinycld/core/client/ui/form'
import { Menu } from '@tinycld/core/client/ui/menu'
import { EllipsisVertical } from 'lucide-react-native'
import { memo } from 'react'
import { useFormContext } from 'react-hook-form'
import { Platform, Pressable, Text, View, type ViewInstance } from 'react-native'
import type { AccountOption } from '../../hooks/use-account-options'
import type { LineActions } from '../../hooks/use-entry-lines'
import type { EntryMoney } from '../../lib/entry-money'
import type { EntryFormValues } from '../../shared/entry-schema'
import { EntryCell } from './EntryCells'

// One tree of elements for the row and the card, with other classes: a change of the width must not mount a line again,
// which loses the focus that it has
const LAYOUTS = {
    table: {
        row: 'min-h-13 flex-row items-start gap-2 px-2 py-1',
        account: 'min-w-0 flex-[2]',
        amounts: 'w-64 flex-row gap-2',
        amount: 'min-w-0 flex-1',
        memo: 'min-w-0 flex-[2]',
        label: 'hidden',
    },
    card: {
        row: 'flex-row flex-wrap items-start gap-2 p-3',
        account: 'min-w-0 flex-1',
        amounts: 'order-last w-full flex-row gap-2',
        amount: 'min-w-0 flex-1',
        memo: 'order-last w-full',
        label: 'text-xs text-muted-foreground',
    },
}

interface LineProps {
    index: number
    lineId: string
    /** The count of lines of the entry, also of those that are not mounted */
    total: number
    /** The messages of this line, one on each row of the text */
    errorText: string
    isTable: boolean
    options: AccountOption[]
    actions: LineActions
    money: EntryMoney
    /** A post is on its way */
    isLocked: boolean
}

type ErrorProps = LineProps & { isVisible: boolean; className: string }

// The trigger of the select is no target of a ref, so the wrapper finds the node that takes the focus on web. A phone
// has no focus to show, so its keyboard goes to the debit
function accountFocusNode(node: ViewInstance, lineId: string, actions: LineActions) {
    return {
        focus() {
            if (Platform.OS !== 'web') return actions.focus(lineId, 'debit')
            const root = node as unknown as HTMLElement
            const target = root.querySelector<HTMLElement>('[tabindex="0"]') ?? root
            target.focus()
        },
    }
}

function AccountPick({ index, lineId, options, actions, isLocked }: LineProps) {
    const { control } = useFormContext<EntryFormValues>()
    const register = actions.register(lineId, 'account')
    return (
        <View
            ref={node => register(node ? accountFocusNode(node, lineId, actions) : null)}
            className="min-w-0"
        >
            <SelectInput
                name={`lines.${index}.account`}
                control={control}
                label={`Line ${index + 1} account`}
                hideLabel
                hideError
                options={options}
                disabled={isLocked}
                placeholder="Choose account"
                testID={`entry-line-account-${index}`}
                wrapperProps={{ style: { marginBottom: 0, minWidth: 0 } }}
            />
        </View>
    )
}

function LineMenu({ index, total, actions, isLocked }: LineProps) {
    const isFirst = index === 0
    const isLast = index === total - 1
    const color = useThemeColor('muted-foreground')
    // With no menu, a locked line has no action. The space stays, so the columns do not move
    if (isLocked) return <View className="size-11" />
    return (
        <Menu
            // A move keeps the line mounted but changes its index; a new key drops the sheet that still closes
            key={index}
            title={`Line ${index + 1}`}
            placement="bottom-end"
            trigger={
                <Pressable
                    testID={`entry-line-menu-${index}`}
                    accessibilityRole="button"
                    accessibilityLabel={`Actions for line ${index + 1}`}
                    className="size-11 items-center justify-center"
                >
                    <EllipsisVertical size={18} color={color} />
                </Pressable>
            }
        >
            <Menu.Item
                label="Move up"
                isDisabled={isFirst}
                onSelect={() => actions.moveUp(index)}
            />
            <Menu.Item
                label="Move down"
                isDisabled={isLast}
                onSelect={() => actions.moveDown(index)}
            />
            <Menu.Item label="Delete line" isDestructive onSelect={() => actions.remove(index)} />
        </Menu>
    )
}

// The errors of the fields and a refusal of the server for this line. A row of the table has them under it. A card has
// them under its amounts: under the memo they are out of view on a phone when the focus goes to an amount
function LineError({ index, errorText, isVisible, className }: ErrorProps) {
    if (!isVisible || errorText === '') return null
    const texts = errorText.split('\n').map(message => (
        <Text key={message} className="text-xs text-danger">
            {message}
        </Text>
    ))
    return (
        <View testID={`entry-line-error-${index}`} role="alert" className={`gap-0.5 ${className}`}>
            {texts}
        </View>
    )
}

function Cell({ column, ...props }: LineProps & { column: 'debit' | 'credit' | 'memo' }) {
    return <EntryCell column={column} {...props} />
}

export const EntryLine = memo(function EntryLine(props: LineProps) {
    const { index, total, isTable } = props
    const layout = LAYOUTS[isTable ? 'table' : 'card']
    return (
        // The position, for a screen reader: not all lines are mounted
        <View
            role="group"
            aria-label={`Line ${index + 1} of ${total}`}
            className="border-b border-border"
        >
            <View testID={`entry-line-${index}`} className={layout.row}>
                <View className="min-h-11 w-8 items-center justify-center">
                    <Text className="text-sm text-muted-foreground">{index + 1}</Text>
                </View>
                <View className={layout.account}>
                    <AccountPick {...props} />
                </View>
                <View className={layout.amounts}>
                    <View className={layout.amount}>
                        <Text className={layout.label}>Debit</Text>
                        <Cell column="debit" {...props} />
                    </View>
                    <View className={layout.amount}>
                        <Text className={layout.label}>Credit</Text>
                        <Cell column="credit" {...props} />
                    </View>
                </View>
                <LineError {...props} isVisible={!isTable} className="order-last w-full" />
                <View className={layout.memo}>
                    <Cell column="memo" {...props} />
                </View>
                <LineMenu {...props} />
            </View>
            <LineError {...props} isVisible={isTable} className="px-3 pb-1" />
        </View>
    )
})
