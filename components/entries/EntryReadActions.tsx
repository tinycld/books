// What a person may do with an entry on its page. A phone has no room for each button: its "More" holds the reversal
// and the void
import { useBreakpoint } from '@tinycld/core/client/components/workspace/use-breakpoint'
import { Button, ButtonText } from '@tinycld/core/client/ui/button'
import { Menu } from '@tinycld/core/client/ui/menu'
import { View } from 'react-native'

interface ActionsProps {
    edit?: () => void
    voidEntry?: () => void
    reverse?: () => void
}

export function EntryReadActions({ edit, voidEntry, reverse }: ActionsProps) {
    const isWide = useBreakpoint() !== 'mobile'
    if (!edit && !voidEntry && !reverse) return null
    return (
        <View
            testID="entry-actions"
            className="flex-row flex-wrap items-center justify-end gap-2 border-t border-border px-4 py-2"
        >
            <WideAction isVisible={isWide} label="Void" testID="entry-void" onPress={voidEntry} />
            <WideAction
                isVisible={isWide}
                label="Reverse"
                testID="entry-reverse"
                onPress={reverse}
            />
            <MoreActions isVisible={!isWide} reverse={reverse} voidEntry={voidEntry} />
            <EditButton onPress={edit} />
        </View>
    )
}

function EditButton({ onPress }: { onPress?: () => void }) {
    if (!onPress) return null
    return (
        <Button testID="entry-edit" size="sm" onPress={onPress}>
            <ButtonText>Edit</ButtonText>
        </Button>
    )
}

interface WideActionProps {
    isVisible: boolean
    label: string
    testID: string
    onPress?: () => void
}

function WideAction({ isVisible, label, testID, onPress }: WideActionProps) {
    if (!isVisible || !onPress) return null
    return (
        <Button testID={testID} variant="outline" size="sm" onPress={onPress}>
            <ButtonText>{label}</ButtonText>
        </Button>
    )
}

function MoreActions({
    isVisible,
    reverse,
    voidEntry,
}: Omit<ActionsProps, 'edit'> & { isVisible: boolean }) {
    if (!isVisible || (!reverse && !voidEntry)) return null
    const trigger = (
        <Button testID="entry-more" variant="outline" size="sm">
            <ButtonText>More</ButtonText>
        </Button>
    )
    return (
        <Menu title="More" placement="top-end" trigger={trigger}>
            <MoreItem label="Reverse" onSelect={reverse} />
            <MoreItem label="Void" isDestructive onSelect={voidEntry} />
        </Menu>
    )
}

function MoreItem({
    label,
    isDestructive = false,
    onSelect,
}: {
    label: string
    isDestructive?: boolean
    onSelect?: () => void
}) {
    if (!onSelect) return null
    return <Menu.Item label={label} isDestructive={isDestructive} onSelect={onSelect} />
}
