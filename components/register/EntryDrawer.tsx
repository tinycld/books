// The entry of a row of the register, read only: beside the list on a wide screen, over it elsewhere
import { useBreakpoint } from '@tinycld/core/client/components/workspace/use-breakpoint'
import { openPage } from '@tinycld/core/client/lib/open-page'
import { useRegisterShortcuts, useShortcutScope } from '@tinycld/core/client/lib/shortcuts'
import { useThemeColor } from '@tinycld/core/client/lib/use-app-theme'
import { Button, ButtonText } from '@tinycld/core/client/ui/button'
import {
    Drawer,
    DrawerBackdrop,
    DrawerBody,
    DrawerCloseButton,
    DrawerContent,
    DrawerHeader,
} from '@tinycld/core/client/ui/drawer'
import { formatMoney } from '@tinycld/core/shared/lib/money'
import { X } from 'lucide-react-native'
import { useMemo } from 'react'
import { Text, View } from 'react-native'
import { useBookHref } from '../../hooks/use-book'
import type { RegisterModel, RegisterRow } from '../../hooks/use-register'
import { useReturnFocus } from '../../hooks/use-return-focus'
import { entryNumberLabel, formatDay } from '../../shared/register'
import { useRegisterStore } from '../../stores/register-store'

const amountText = (amount: number, currency: string) =>
    amount === 0 ? '' : formatMoney(amount, currency)

function Field({ id, label, value }: { id: string; label: string; value: string }) {
    return (
        <View testID={`register-drawer-field-${id}`} className="gap-0.5">
            <Text className="text-xs text-muted-foreground">{label}</Text>
            <Text className="text-sm text-foreground">{value}</Text>
        </View>
    )
}

function LineMemo({ memo }: { memo: string }) {
    if (memo === '') return null
    return (
        <Text numberOfLines={2} className="text-xs text-muted-foreground">
            {memo}
        </Text>
    )
}

function EntryLine({ line, currency }: { line: RegisterRow['lines'][number]; currency: string }) {
    return (
        <View
            testID={`register-drawer-line-${line.id}`}
            className={`gap-0.5 border-b border-border p-2 ${line.isThisAccount ? 'bg-accent' : ''}`}
        >
            <View className="flex-row items-center gap-2">
                <Text numberOfLines={2} className="min-w-0 flex-1 text-sm text-foreground">
                    {line.accountName}
                </Text>
                <Text className="w-24 text-right text-sm text-foreground">
                    {amountText(line.debit, currency)}
                </Text>
                <Text className="w-24 text-right text-sm text-foreground">
                    {amountText(line.credit, currency)}
                </Text>
            </View>
            <LineMemo memo={line.memo} />
        </View>
    )
}

function LinesHeading() {
    const cell = 'text-xs font-semibold uppercase text-muted-foreground'
    return (
        <View className="flex-row items-center gap-2 border-b border-border px-2 py-1">
            <Text className={`min-w-0 flex-1 ${cell}`}>Account</Text>
            <Text className={`w-24 text-right ${cell}`}>Debit</Text>
            <Text className={`w-24 text-right ${cell}`}>Credit</Text>
        </View>
    )
}

/** A panel beside the list is no layer, so Escape does not close it by itself. */
function useCloseKey(isInline: boolean) {
    const close = useRegisterStore(s => s.close)
    const scopeOwner = useShortcutScope('compose')
    const shortcuts = useMemo(
        () => [
            {
                id: 'books.register.close-entry',
                keys: 'Escape',
                scope: 'compose' as const,
                description: 'Close the entry',
                when: () => isInline,
                run: close,
            },
        ],
        [close, isInline]
    )
    useRegisterShortcuts(shortcuts, scopeOwner)
}

function OpenEntry({ entryId, accountId }: { entryId: string; accountId: string }) {
    const href = useBookHref()
    return (
        <Button
            testID="register-open-entry"
            variant="outline"
            size="sm"
            // `from` names the register that the back link of the entry leads to
            onPress={() => openPage(href(`entries/${entryId}?from=${accountId}`))}
        >
            <ButtonText>Open entry</ButtonText>
        </Button>
    )
}

interface EntryProps {
    row: RegisterRow
    accountId: string
    currency: string
    isInline: boolean
}

function Entry({ row, accountId, currency, isInline }: EntryProps) {
    const color = useThemeColor('foreground')
    useCloseKey(isInline)
    const number = entryNumberLabel(row.number)
    const lines = row.lines.map(line => <EntryLine key={line.id} line={line} currency={currency} />)
    return (
        <DrawerContent
            testID="register-entry-drawer"
            role={isInline ? 'complementary' : 'dialog'}
            aria-label={`Entry ${number}`}
            className={isInline ? 'w-[380px]' : undefined}
        >
            <DrawerHeader className="border-b border-border">
                <Text accessibilityRole="header" className="text-lg font-semibold text-foreground">
                    {number}
                </Text>
                <DrawerCloseButton accessibilityLabel="Close" testID="register-drawer-close">
                    <X size={18} color={color} />
                </DrawerCloseButton>
            </DrawerHeader>
            <DrawerBody className="shrink">
                <View className="gap-3">
                    <View className="flex-row flex-wrap gap-x-6 gap-y-3">
                        <Field id="date" label="Date" value={formatDay(row.date)} />
                        <Field id="number" label="Number" value={number} />
                        <Field id="type" label="Type" value={row.typeLabel} />
                        <Field id="status" label="Status" value={row.statusLabel} />
                    </View>
                    <Field id="memo" label="Memo" value={row.entryMemo} />
                    <View>
                        <LinesHeading />
                        {lines}
                    </View>
                    <OpenEntry entryId={row.entryId} accountId={accountId} />
                </View>
            </DrawerBody>
        </DrawerContent>
    )
}

export function EntryDrawer({ model }: { model: RegisterModel }) {
    const selected = useRegisterStore(s => s.selected)
    const close = useRegisterStore(s => s.close)
    const breakpoint = useBreakpoint()
    const isInline = breakpoint === 'desktop'
    const anchor = breakpoint === 'mobile' ? 'bottom' : 'right'
    const row =
        selected?.accountId === model.accountId
            ? model.rows.find(each => each.entryId === selected.entryId)
            : undefined
    const panelRef = useReturnFocus(isInline && row !== undefined)
    const content = row ? (
        <Entry
            row={row}
            accountId={model.accountId}
            currency={model.currency}
            isInline={isInline}
        />
    ) : null
    return (
        <View ref={panelRef} className="flex-row">
            <Drawer
                isOpen={row !== undefined}
                onClose={close}
                anchor={anchor}
                size={anchor === 'bottom' ? 'lg' : 'md'}
                presentation={isInline ? 'inline' : 'overlay'}
            >
                <DrawerBackdrop testID="register-drawer-backdrop" />
                {content}
            </Drawer>
        </View>
    )
}
