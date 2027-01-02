import { Text, View } from 'react-native'

export type EntryState = 'draft' | 'posted' | 'void' | 'overdue'

const BADGES: Record<EntryState, { label: string; box: string; text: string }> = {
    draft: { label: 'Draft', box: 'border-border', text: 'text-muted-foreground' },
    posted: { label: 'Posted', box: 'border-success', text: 'text-success' },
    void: { label: 'Void', box: 'border-border', text: 'text-muted-foreground' },
    overdue: { label: 'Overdue', box: 'border-danger', text: 'text-danger' },
}

export function EntryStatusBadge({ status }: { status: EntryState }) {
    const badge = BADGES[status]
    return (
        <View className={`rounded-full border px-2 py-0.5 ${badge.box}`}>
            <Text className={`text-xs font-medium ${badge.text}`}>{badge.label}</Text>
        </View>
    )
}
