// The register of one account: its header, its range, its lines and the entry of one of them
import { DocumentTitle } from '@tinycld/core/client/components/DocumentTitle'
import { HelpIcon } from '@tinycld/core/client/components/help/HelpIcon'
import { LoadingState } from '@tinycld/core/client/components/LoadingState'
import { PageHeading } from '@tinycld/core/client/components/PageHeading'
import { openPage } from '@tinycld/core/client/lib/open-page'
import { useShortcutScope } from '@tinycld/core/client/lib/shortcuts'
import { useThemeColor } from '@tinycld/core/client/lib/use-app-theme'
import { useNavigateBack } from '@tinycld/core/client/lib/use-navigate-back'
import { Button, ButtonText } from '@tinycld/core/client/ui/button'
import { PickMenu } from '@tinycld/core/client/ui/pick-menu'
import { ShortcutButton } from '@tinycld/core/client/ui/shortcut-button'
import { ArrowLeft } from 'lucide-react-native'
import { useState } from 'react'
import { type LayoutChangeEvent, Pressable, Text, View } from 'react-native'
import type { Account } from '../../hooks/use-accounts'
import { useBookHref } from '../../hooks/use-book'
import { useBookAccess } from '../../hooks/use-book-access'
import { type RegisterModel, useRegister } from '../../hooks/use-register'
import { accountDisplay, balanceText, balanceTone } from '../../lib/account-display'
import { formatDay, RANGE_PRESETS } from '../../shared/register'
import { OpenSidebarButton } from '../book/OpenSidebarButton'
import { EntryDrawer } from './EntryDrawer'
import { REGISTER_TABLE_MIN_WIDTH, RegisterRows } from './RegisterRows'

function BackLink() {
    const color = useThemeColor('muted-foreground')
    const href = useBookHref()
    const back = useNavigateBack(() => href('accounts'))
    return (
        <Pressable
            testID="register-back"
            accessibilityRole="link"
            onPress={back}
            className="min-h-11 flex-row items-center gap-1 self-start"
        >
            <ArrowLeft size={16} color={color} />
            <Text className="text-sm text-muted-foreground">Chart of Accounts</Text>
        </Pressable>
    )
}

function AccountNumber({ number }: { number: string }) {
    if (number === '') return null
    return <Text className="text-sm text-muted-foreground">{number}</Text>
}

function InactiveLabel({ isVisible }: { isVisible: boolean }) {
    if (!isVisible) return null
    return (
        <Text testID="register-inactive" className="text-xs italic text-muted-foreground">
            Inactive
        </Text>
    )
}

function TitleBlock({ account }: { account: Account | undefined }) {
    if (!account) return null
    const { typeLabel, detailLabel } = accountDisplay(account.type, account.detail_type)
    return (
        <View testID="register-title" className="min-w-0 gap-0.5">
            <DocumentTitle pkg="Books" title={account.name} />
            <View className="flex-row flex-wrap items-baseline gap-2">
                <AccountNumber number={account.number} />
                <PageHeading className="text-2xl font-semibold text-foreground">
                    {account.name}
                </PageHeading>
                <InactiveLabel isVisible={account.inactive} />
            </View>
            <Text className="text-xs text-muted-foreground">
                {typeLabel} · {detailLabel}
            </Text>
        </View>
    )
}

interface FigureProps {
    testID: string
    label: string
    balance: number | null
    currency: string
    size: string
    isPending: boolean
}

// While the sums are read again, the figure is the one of before
function figureTone(balance: number | null, isPending: boolean) {
    if (isPending) return 'text-muted-foreground'
    if (balance !== null && balance < 0) return 'text-danger'
    return balanceTone(balance)
}

function Figure({ testID, label, balance, currency, size, isPending }: FigureProps) {
    const tone = figureTone(balance, isPending)
    return (
        <View>
            <Text className="text-xs text-muted-foreground">{label}</Text>
            <Text testID={testID} className={`${size} ${tone}`}>
                {balanceText(balance, currency)}
            </Text>
        </View>
    )
}

const SHOWS_FIGURES = new Set(['ready', 'empty', 'empty-range'])

function Balances({ model }: { model: RegisterModel }) {
    if (!SHOWS_FIGURES.has(model.state)) return null
    const { currency } = model
    return (
        <View className="gap-1">
            <View className="flex-row flex-wrap items-start gap-6">
                <Figure
                    testID="register-opening-balance"
                    label="Opening balance"
                    balance={model.openingBalance}
                    currency={currency}
                    size="text-base font-medium"
                    isPending={model.isSumsPending}
                />
                <View>
                    <Figure
                        testID="register-ending-balance"
                        label="Ending balance"
                        balance={model.endingBalance}
                        currency={currency}
                        size="text-2xl font-semibold"
                        isPending={model.isSumsPending}
                    />
                    <Text
                        testID="register-balance-through"
                        className="text-xs text-muted-foreground"
                    >
                        through {formatDay(model.range.to)}
                    </Text>
                </View>
            </View>
            <ParentNote isVisible={model.hasSubAccounts} />
        </View>
    )
}

function ParentNote({ isVisible }: { isVisible: boolean }) {
    if (!isVisible) return null
    return (
        <Text testID="register-parent-note" className="text-xs text-muted-foreground">
            Own transactions only
        </Text>
    )
}

function RangeSelect({ model }: { model: RegisterModel }) {
    if (!model.account) return null
    const items = RANGE_PRESETS.map(({ id, label }) => ({
        id,
        label,
        isSelected: id === model.preset,
        onSelect: () => model.setPreset(id),
    }))
    const selected = RANGE_PRESETS.find(each => each.id === model.preset)
    return (
        <View className="flex-row">
            <PickMenu
                testID="register-range"
                purpose="Date range"
                label={selected?.label ?? ''}
                size="touch"
                items={items}
            />
        </View>
    )
}

function NewEntry({ accountId }: { accountId: string | undefined }) {
    const href = useBookHref()
    const { canWrite } = useBookAccess()
    const scope = useShortcutScope('list')
    if (!accountId || !canWrite) return null
    return (
        <ShortcutButton
            label="New entry"
            variant="outline"
            size="sm"
            testID="register-new-entry"
            shortcut={{ keys: 'n', scope: 'list' }}
            scopeOwner={scope}
            onPress={() => openPage(href(`entries/new?from=${accountId}`))}
        />
    )
}

function Header({ model }: { model: RegisterModel }) {
    return (
        <View className="gap-2 border-b border-border px-4 pb-3 pt-2">
            <View className="flex-row items-center gap-2">
                <OpenSidebarButton />
                <BackLink />
                <View className="flex-1" />
                <HelpIcon topic="books:account-register" />
            </View>
            <View className="flex-row flex-wrap items-end justify-between gap-4">
                <TitleBlock account={model.account} />
                <Balances model={model} />
            </View>
            <View className="flex-row flex-wrap items-center justify-between gap-2">
                <RangeSelect model={model} />
                <NewEntry accountId={model.account?.id} />
            </View>
        </View>
    )
}

function Problem({ model }: { model: RegisterModel }) {
    if (model.state === 'error') {
        return (
            <View testID="register-error" className="items-center gap-3 p-6">
                <Text role="alert" className="text-base font-medium text-foreground">
                    Could not load this register
                </Text>
                <Button testID="register-retry" variant="outline" size="sm" onPress={model.retry}>
                    <ButtonText>Retry</ButtonText>
                </Button>
            </View>
        )
    }
    if (model.state !== 'not-found') return null
    return (
        <Text testID="register-not-found" className="p-8 text-center text-base text-foreground">
            This account does not exist
        </Text>
    )
}

function StaleSums({ isVisible, onRetry }: { isVisible: boolean; onRetry: () => void }) {
    if (!isVisible) return null
    return (
        <View testID="register-stale" className="flex-row flex-wrap items-center gap-2 px-4 py-2">
            <Text role="alert" className="text-sm text-danger">
                The balances did not update
            </Text>
            <Button variant="outline" size="sm" onPress={onRetry}>
                <ButtonText>Retry</ButtonText>
            </Button>
        </View>
    )
}

function ShowFiscalYear({ model }: { model: RegisterModel }) {
    if (model.preset === 'this-fiscal-year') return null
    return (
        <Button
            testID="register-show-fiscal-year"
            variant="outline"
            size="sm"
            onPress={() => model.setPreset('this-fiscal-year')}
        >
            <ButtonText>Show this fiscal year</ButtonText>
        </Button>
    )
}

function Empty({ model }: { model: RegisterModel }) {
    if (model.state === 'empty') {
        return (
            <View testID="register-empty" className="items-center gap-2 p-8">
                <Text className="text-base font-medium text-foreground">No transactions yet</Text>
                <Text className="text-center text-sm text-muted-foreground">
                    Transactions appear here once journal entries are posted.
                </Text>
            </View>
        )
    }
    if (model.state !== 'empty-range') return null
    return (
        <View testID="register-empty-range" className="items-center gap-3 p-8">
            <Text className="text-base font-medium text-foreground">
                No transactions in this range
            </Text>
            <ShowFiscalYear model={model} />
        </View>
    )
}

function Body({ model, isTable }: { model: RegisterModel; isTable: boolean | null }) {
    if (model.state === 'loading' && !model.isListLoading) {
        return (
            <View testID="register-loading" className="flex-1">
                <LoadingState />
            </View>
        )
    }
    const hasList = model.state === 'ready' || model.isListLoading
    if (!hasList || isTable === null) return null
    return <RegisterRows model={model} isTable={isTable} />
}

export function RegisterScreen({ accountId }: { accountId: string }) {
    const model = useRegister(accountId)
    // Null before the first layout: a wide window must not draw cards first
    const [width, setWidth] = useState<number | null>(null)
    const isTable = width === null ? null : width >= REGISTER_TABLE_MIN_WIDTH
    const measure = (event: LayoutChangeEvent) => setWidth(event.nativeEvent.layout.width)
    return (
        <View className="flex-1 flex-row bg-background">
            <View testID="register-main" className="min-w-0 flex-1" onLayout={measure}>
                <Header model={model} />
                <StaleSums isVisible={model.isSumsStale} onRetry={model.retrySums} />
                <Problem model={model} />
                <Empty model={model} />
                <Body model={model} isTable={isTable} />
            </View>
            <EntryDrawer model={model} />
        </View>
    )
}
