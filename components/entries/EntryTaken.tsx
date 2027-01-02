// The entry was posted or deleted while the form holds text that it does not have. The text stays on the screen until
// the person chooses to leave it
import { Pressable, Text, View } from 'react-native'
import type { TakenEntry } from '../../hooks/use-entry-form'

const wordsOf = (taken: TakenEntry) => {
    if (taken.kind === 'deleted') {
        return {
            said: 'This draft was deleted. What you typed is not saved.',
            action: 'Go to Journal Entries',
        }
    }
    return {
        said: `Entry ${taken.number} is posted, without your last changes. To change it, open it and choose Edit.`,
        action: `Open entry ${taken.number}`,
    }
}

interface TakenProps {
    taken: TakenEntry | undefined
    /** Drops the typed text */
    onLeave: (taken: TakenEntry) => void
}

export function EntryTaken({ taken, onLeave }: TakenProps) {
    if (!taken) return null
    const { said, action } = wordsOf(taken)
    return (
        <View testID="entry-elsewhere" role="alert" className="gap-1 px-4 pt-3">
            <Text className="text-sm text-danger">{said}</Text>
            <Pressable
                testID="entry-elsewhere-open"
                accessibilityRole="button"
                onPress={() => onLeave(taken)}
                className="min-h-11 justify-center self-start"
            >
                <Text className="text-sm font-medium text-primary">{action}</Text>
            </Pressable>
        </View>
    )
}
