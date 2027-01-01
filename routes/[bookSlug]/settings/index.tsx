import { LoadingState } from '@tinycld/core/client/components/LoadingState'
import { openPage } from '@tinycld/core/client/lib/open-page'
import { Pressable, Text, View } from 'react-native'
import { BookPage } from '../../../components/book/BookPage'
import { useBookHref } from '../../../hooks/use-book'
import { useBookAccess } from '../../../hooks/use-book-access'
import { canOpenSection, SECTIONS } from '../../../lib/settings-sections'

export { AppErrorBoundary as ErrorBoundary } from '@tinycld/core/client/components/AppErrorBoundary'

function SectionList() {
    const href = useBookHref()
    const access = useBookAccess()
    if (access.isLoading) return <LoadingState />
    const sections = SECTIONS.filter(section => canOpenSection(section.id, access))
    const rows = sections.map(section => (
        <Pressable
            key={section.id}
            testID={`books-settings-section-${section.id}`}
            accessibilityRole="link"
            onPress={() => openPage(href(`settings/${section.id}`))}
            className="min-h-11 rounded-md border border-border p-3 hover:bg-accent"
        >
            <Text className="text-sm font-semibold text-foreground">{section.label}</Text>
            <Text className="text-xs text-muted-foreground">{section.summary}</Text>
        </Pressable>
    ))
    return (
        <View className="gap-2" testID="books-settings">
            {rows}
        </View>
    )
}

export default function BookSettings() {
    return (
        <BookPage title="Settings">
            <SectionList />
        </BookPage>
    )
}
