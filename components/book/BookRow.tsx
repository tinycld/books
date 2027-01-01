import { openPage } from '@tinycld/core/client/lib/open-page'
import { Button, ButtonText } from '@tinycld/core/client/ui/button'
import { Text, View } from 'react-native'
import type { Book } from '../../hooks/use-books'
import { type bookActions, defaultLevelLabel } from '../../lib/book-forms'
import { bookHref } from '../../lib/book-href'

export type BookAction = 'rename' | 'archive' | 'delete'

interface BookRowProps {
    book: Book
    actions: ReturnType<typeof bookActions>
    onAction: (action: BookAction, book: Book) => void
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

export function BookRow({ book, actions, onAction }: BookRowProps) {
    const { slug } = book
    const isArchived = book.archived === true
    const openMembers = () => openPage(bookHref(slug, 'settings/access'))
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
                        {book.name}
                    </Text>
                    <ArchivedChip isVisible={isArchived} slug={slug} />
                </View>
                <Text className="text-xs text-muted-foreground" numberOfLines={1}>
                    {slug}
                </Text>
                <Text className="text-xs text-muted-foreground">
                    Default access: {defaultLevelLabel(book.default_level)}
                </Text>
            </View>
            <View className="flex-row flex-wrap items-center gap-2">
                <RowButton
                    isVisible={actions.canRename}
                    label="Rename"
                    testID={`books-book-rename-${slug}`}
                    onPress={() => onAction('rename', book)}
                />
                <RowButton
                    isVisible={actions.canArchive}
                    label={isArchived ? 'Unarchive' : 'Archive'}
                    testID={`books-book-archive-${slug}`}
                    onPress={() => onAction('archive', book)}
                />
                <RowButton
                    isVisible={actions.canDelete}
                    label="Delete"
                    testID={`books-book-delete-${slug}`}
                    onPress={() => onAction('delete', book)}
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
