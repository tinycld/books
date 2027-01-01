import { useBreakpoint } from '@tinycld/core/client/components/workspace/use-breakpoint'
import { openPage } from '@tinycld/core/client/lib/open-page'
import { useThemeColor } from '@tinycld/core/client/lib/use-app-theme'
import { Button, ButtonText, ServerActionButton } from '@tinycld/core/client/ui/button'
import { PressableChoice } from '@tinycld/core/client/ui/choice'
import { Menu } from '@tinycld/core/client/ui/menu'
import { PlainInput } from '@tinycld/core/client/ui/PlainInput'
import { Popover } from '@tinycld/core/client/ui/popover'
import { CheckSquare } from 'lucide-react-native'
import { Text, View } from 'react-native'
import type { AccountActions } from '../../hooks/use-account-actions'
import type { AccountTree } from '../../hooks/use-account-tree'
import { useBookHref } from '../../hooks/use-book'
import { GROUP_LABELS } from '../../lib/account-display'
import type { AccountGroup } from '../../shared/account-types'
import { useAccountsUiStore } from '../../stores/accounts-ui-store'

const GROUPS = Object.keys(GROUP_LABELS) as AccountGroup[]

interface ToggleProps {
    label: string
    isChecked: boolean
    kind: 'checkbox' | 'switch'
    testID: string
    onPress: () => void
}

function ToggleChip({ label, isChecked, kind, testID, onPress }: ToggleProps) {
    const fill = isChecked ? 'bg-primary border-primary' : 'border-border'
    const text = isChecked ? 'text-primary-foreground' : 'text-foreground'
    return (
        <PressableChoice
            kind={kind}
            isChecked={isChecked}
            testID={testID}
            accessibilityLabel={label}
            onPress={onPress}
            className={`min-h-11 justify-center rounded-full border px-3 ${fill}`}
        >
            <Text className={`text-sm ${text}`}>{label}</Text>
        </PressableChoice>
    )
}

function Filters({ tree }: { tree: AccountTree }) {
    const chips = GROUPS.map(group => (
        <ToggleChip
            key={group}
            kind="checkbox"
            testID={`account-filter-${group}`}
            label={GROUP_LABELS[group].many}
            isChecked={tree.group === group}
            onPress={() => tree.toggleGroup(group)}
        />
    ))
    return (
        <View className="flex-row flex-wrap items-center gap-2">
            {chips}
            <ToggleChip
                kind="switch"
                testID="account-show-inactive"
                label="Show inactive"
                isChecked={tree.showInactive}
                onPress={() => tree.setShowInactive(!tree.showInactive)}
            />
        </View>
    )
}

function FilterArea({ tree }: { tree: AccountTree }) {
    const isPhone = useBreakpoint() === 'mobile'
    if (!isPhone) return <Filters tree={tree} />
    const trigger = (
        <Button variant="outline" size="sm" testID="account-filter-button">
            <ButtonText>{`Filters (${tree.filterCount})`}</ButtonText>
        </Button>
    )
    return (
        <Popover trigger={trigger} title="Filters">
            <View className="p-3">
                <Filters tree={tree} />
            </View>
        </Popover>
    )
}

interface BatchProps {
    tree: AccountTree
    actions: AccountActions
}

function BatchActions({ tree, actions }: BatchProps) {
    const isPhone = useBreakpoint() === 'mobile'
    const color = useThemeColor('foreground')
    const isDisabled = tree.selectedIds.length === 0 || actions.isWorking
    const face = isPhone ? (
        <CheckSquare size={16} color={color} />
    ) : (
        <ButtonText>Batch actions</ButtonText>
    )
    const trigger = (
        <Button
            variant="outline"
            size="sm"
            testID="account-batch-actions"
            accessibilityLabel="Batch actions"
            isDisabled={isDisabled}
        >
            {face}
        </Button>
    )
    const run = () => {
        const ids = tree.selectedIds
        actions.setInactive(ids, true, () => tree.untick(ids))
    }
    return (
        <Menu trigger={trigger} title="Batch actions">
            <Menu.Item label="Make inactive" isDisabled={isDisabled} onSelect={run} />
        </Menu>
    )
}

function WriteActions({ tree, actions, canWrite }: BatchProps & { canWrite: boolean }) {
    const isPhone = useBreakpoint() === 'mobile'
    const href = useBookHref()
    const openNew = useAccountsUiStore(s => s.openNew)
    if (!canWrite) return null
    // A phone has its New account beside the title
    const create = isPhone ? null : (
        <ServerActionButton size="sm" testID="account-new-toolbar" onPress={() => openNew()}>
            <ButtonText>New account</ButtonText>
        </ServerActionButton>
    )
    return (
        <>
            <Button
                variant="outline"
                size="sm"
                testID="account-import-link"
                onPress={() => openPage(href('accounts/import'))}
            >
                <ButtonText>Import</ButtonText>
            </Button>
            <BatchActions tree={tree} actions={actions} />
            {create}
        </>
    )
}

export function AccountToolbar({ tree, actions, canWrite }: BatchProps & { canWrite: boolean }) {
    const toggleLabel = tree.areAllCollapsed ? 'Expand all' : 'Collapse all'
    return (
        <View className="gap-2">
            <View className="flex-row flex-wrap items-center gap-2">
                <PlainInput
                    testID="account-search"
                    accessibilityLabel="Search accounts"
                    placeholder="Filter by name or number"
                    value={tree.query}
                    onChangeText={tree.setQuery}
                    className="min-h-11 min-w-40 flex-1 rounded-md border border-border px-3 text-sm text-foreground"
                />
                <Button
                    variant="ghost"
                    size="sm"
                    testID="account-toggle-all"
                    isDisabled={!tree.canToggleAll}
                    onPress={tree.toggleAll}
                >
                    <ButtonText>{toggleLabel}</ButtonText>
                </Button>
                <WriteActions tree={tree} actions={actions} canWrite={canWrite} />
            </View>
            <FilterArea tree={tree} />
        </View>
    )
}
