// The title of the list, its new button and its filters
import { HelpIcon } from '@tinycld/core/client/components/help/HelpIcon'
import { PageHeading } from '@tinycld/core/client/components/PageHeading'
import { openPage } from '@tinycld/core/client/lib/open-page'
import { useShortcutScope } from '@tinycld/core/client/lib/shortcuts'
import { useThemeColor } from '@tinycld/core/client/lib/use-app-theme'
import { PressableChoice } from '@tinycld/core/client/ui/choice'
import { PlainInput } from '@tinycld/core/client/ui/PlainInput'
import { PickMenu } from '@tinycld/core/client/ui/pick-menu'
import { ShortcutButton } from '@tinycld/core/client/ui/shortcut-button'
import { Search } from 'lucide-react-native'
import { Text, View } from 'react-native'
import { useBookHref } from '../../hooks/use-book'
import type { ListFilters, ListRange, ListStatus } from '../../shared/entry-list'
import { RANGE_PRESETS } from '../../shared/register'
import { OpenSidebarButton } from '../book/OpenSidebarButton'

const NEW = { keys: 'n', scope: 'list' } as const

const STATUSES: { id: ListStatus; label: string }[] = [
    { id: 'all', label: 'All' },
    { id: 'draft', label: 'Draft' },
    { id: 'posted', label: 'Posted' },
    { id: 'void', label: 'Void' },
]

const RANGES: { id: ListRange; label: string }[] = [
    ...RANGE_PRESETS,
    { id: 'all-dates', label: 'All dates' },
]

interface FilterProps {
    filters: ListFilters
    onChange: (change: Partial<ListFilters>) => void
}

export function NewEntryButton({ isVisible }: { isVisible: boolean }) {
    const href = useBookHref()
    const scope = useShortcutScope('list')
    if (!isVisible) return null
    return (
        <ShortcutButton
            label="New journal entry"
            size="sm"
            testID="entries-new"
            shortcut={NEW}
            scopeOwner={scope}
            onPress={() => openPage(href('entries/new'))}
        />
    )
}

function Chips({ filters, onChange }: FilterProps) {
    return STATUSES.map(({ id, label }) => {
        const isOn = filters.status === id
        const fill = isOn ? 'bg-primary border-primary' : 'border-border'
        const text = isOn ? 'text-primary-foreground' : 'text-foreground'
        return (
            <PressableChoice
                key={id}
                kind="checkbox"
                isChecked={isOn}
                testID={`entries-chip-${id}`}
                accessibilityLabel={label}
                onPress={() => onChange({ status: id })}
                className={`min-h-11 justify-center rounded-full border px-3 ${fill}`}
            >
                <Text className={`text-sm ${text}`}>{label}</Text>
            </PressableChoice>
        )
    })
}

function RangeSelect({ filters, onChange }: FilterProps) {
    const items = RANGES.map(({ id, label }) => ({
        id,
        label,
        isSelected: id === filters.range,
        onSelect: () => onChange({ range: id }),
    }))
    const selected = RANGES.find(each => each.id === filters.range)
    return (
        <PickMenu
            testID="entries-range"
            purpose="Date range"
            label={selected?.label ?? ''}
            size="touch"
            items={items}
        />
    )
}

export function EntryListToolbar({
    filters,
    onChange,
    canWrite,
}: FilterProps & { canWrite: boolean }) {
    const color = useThemeColor('muted-foreground')
    return (
        <View className="gap-3 border-b border-border px-4 pb-3 pt-2">
            <View className="flex-row flex-wrap items-center gap-2">
                <OpenSidebarButton />
                <View testID="entries-title" className="min-w-0 flex-1">
                    <PageHeading className="text-2xl font-semibold text-foreground">
                        Journal entries
                    </PageHeading>
                </View>
                <HelpIcon topic="books:journal-entries" />
                <NewEntryButton isVisible={canWrite} />
            </View>
            <View className="min-h-11 max-w-[360px] flex-row items-center gap-2 rounded-md border border-border bg-background px-3">
                <Search size={16} color={color} />
                <PlainInput
                    testID="entries-search"
                    accessibilityLabel="Search journal entries"
                    placeholder="Number or memo"
                    value={filters.search}
                    onChangeText={search => onChange({ search })}
                    className="min-w-0 flex-1 text-sm text-foreground"
                />
            </View>
            <View className="flex-row flex-wrap items-center gap-2">
                <Chips filters={filters} onChange={onChange} />
                <RangeSelect filters={filters} onChange={onChange} />
            </View>
        </View>
    )
}
