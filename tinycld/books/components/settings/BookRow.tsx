import { useOrgHref } from '@tinycld/core/lib/org-routes'
import { Button, ButtonText } from '@tinycld/core/ui/button'
import { router } from 'expo-router'
import { Text, View } from 'react-native'
import type { BookAction, BookRow as BookRowData } from '../../hooks/useBooksSection'
import { defaultLevelLabel } from '../../lib/book-forms'
import { bookPath } from '../../lib/book-routes'

interface BookRowProps {
    row: BookRowData
    onAction: (action: BookAction, row: BookRowData) => void
}

function ArchivedChip({ isVisible, slug }: { isVisible: boolean; slug: string }) {
    if (!isVisible) return null
    return (
        <View
            className="rounded-full border border-border bg-accent px-2 py-0.5"
            testID={`books-book-archived-${slug}`}
        >
            <Text className="text-xs font-medium text-accent-foreground">Archived</Text>
        </View>
    )
}

function RowButton({
    isVisible,
    label,
    testID,
    onPress,
}: {
    isVisible: boolean
    label: string
    testID: string
    onPress: () => void
}) {
    if (!isVisible) return null
    return (
        <Button variant="outline" size="sm" testID={testID} onPress={onPress}>
            <ButtonText>{label}</ButtonText>
        </Button>
    )
}

function useBookRow(row: BookRowData) {
    const orgHref = useOrgHref()
    return {
        // A row names its own book, which may not be the one on screen, so the link is
        // built from the row's slug and not from the current book.
        openMembers: () => router.push(orgHref(bookPath(row.slug, 'settings/access'))),
        defaultText: `Default access: ${defaultLevelLabel(row.default_level)}`,
        archiveLabel: row.archived ? 'Unarchive' : 'Archive',
    }
}

export function BookRow({ row, onAction }: BookRowProps) {
    const { openMembers, defaultText, archiveLabel } = useBookRow(row)
    const { actions, slug } = row
    return (
        <View
            className="flex-row flex-wrap items-center gap-x-3 gap-y-2 border-b border-border py-3"
            testID={`books-book-row-${slug}`}
        >
            <View className="min-w-[200px] flex-1 gap-0.5">
                <View className="flex-row items-center gap-2">
                    <Text
                        className="shrink text-sm font-semibold text-foreground"
                        numberOfLines={1}
                        testID={`books-book-name-${slug}`}
                    >
                        {row.name}
                    </Text>
                    <ArchivedChip isVisible={row.archived} slug={slug} />
                </View>
                <Text className="text-xs text-muted-foreground" numberOfLines={1}>
                    {slug}
                </Text>
                <Text className="text-xs text-muted-foreground">{defaultText}</Text>
            </View>
            <View className="flex-row flex-wrap items-center gap-2">
                <RowButton
                    isVisible={actions.canRename}
                    label="Rename"
                    testID={`books-book-rename-${slug}`}
                    onPress={() => onAction('rename', row)}
                />
                <RowButton
                    isVisible={actions.canArchive}
                    label={archiveLabel}
                    testID={`books-book-archive-${slug}`}
                    onPress={() => onAction('archive', row)}
                />
                <RowButton
                    isVisible={actions.canDelete}
                    label="Delete"
                    testID={`books-book-delete-${slug}`}
                    onPress={() => onAction('delete', row)}
                />
                <RowButton
                    isVisible={actions.canManageMembers}
                    label="Members"
                    testID={`books-book-members-${slug}`}
                    onPress={openMembers}
                />
            </View>
        </View>
    )
}
