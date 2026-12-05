import { Button, ButtonText } from '@tinycld/core/ui/button'
import { Text, View } from 'react-native'
import { useBooksAccess } from '../../hooks/useBooksAccess'
import { useSelfCloseOverride } from '../../hooks/useSelfCloseOverride'
import { isClosedRefusal } from '../../lib/document-messages'
import { GrantOverrideDialog } from './GrantOverrideDialog'

const OFFER = 'As a Books admin, you can give yourself a close-date override and post again.'
const HELD = 'You hold a close-date override. Post again to record this in the closed period.'

function SelfOverride() {
    const override = useSelfCloseOverride()
    const note = override.hasOverride ? HELD : OFFER
    return (
        <View className="gap-2 pt-2" testID="books-close-override">
            <Text className="text-sm text-foreground" testID="books-close-override-note">
                {note}
            </Text>
            <OpenButton isVisible={!override.hasOverride} onPress={override.open} />
            <GrantOverrideDialog
                isVisible={override.isOpen}
                form={override.form}
                users={override.self}
                isSubmitting={override.isSubmitting}
                onSubmit={override.submit}
                onClose={override.close}
            />
        </View>
    )
}

function OpenButton({ isVisible, onPress }: { isVisible: boolean; onPress: () => void }) {
    if (!isVisible) return null
    return (
        <Button
            size="sm"
            variant="outline"
            className="self-start"
            testID="books-close-override-open"
            onPress={onPress}
        >
            <ButtonText>Override the close date</ButtonText>
        </Button>
    )
}

/**
 * Under the refusal of a post that the close date stopped: a Books admin's way to an
 * override without leaving the form. The post never goes through on its own: the admin
 * grants the override with a reason, then presses Post again. Any other user, and any
 * other refusal, shows nothing.
 */
export function CloseOverrideAction({ message }: { message: string | undefined }) {
    const access = useBooksAccess()
    if (!access.isAdmin || message === undefined || !isClosedRefusal(message)) return null
    return <SelfOverride />
}
