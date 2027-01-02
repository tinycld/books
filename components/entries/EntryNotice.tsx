// A screen of an entry that has nothing else to show
import { Button, ButtonText } from '@tinycld/core/client/ui/button'
import { Text, View } from 'react-native'

interface EntryNoticeProps {
    testID: string
    message: string
    onRetry?: () => void
}

function Retry({ onRetry }: { onRetry?: () => void }) {
    if (!onRetry) return null
    return (
        <Button testID="entry-retry" variant="outline" size="sm" onPress={onRetry}>
            <ButtonText>Retry</ButtonText>
        </Button>
    )
}

export function EntryNotice({ testID, message, onRetry }: EntryNoticeProps) {
    return (
        <View
            testID={testID}
            className="flex-1 items-center justify-center gap-3 bg-background p-8"
        >
            <Text role="alert" className="text-center text-base text-foreground">
                {message}
            </Text>
            <Retry onRetry={onRetry} />
        </View>
    )
}
