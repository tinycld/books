import { HelpIcon } from '@tinycld/core/components/help/HelpIcon'
import { LoadingState } from '@tinycld/core/components/LoadingState'
import { Button, ButtonText } from '@tinycld/core/ui/button'
import { Text, View } from 'react-native'
import { type BookAction, type BookDialog, useBooksSection } from '../../hooks/useBooksSection'
import { useLastDefined } from '../../hooks/useLastDefined'
import { ArchiveBookDialog } from './ArchiveBookDialog'
import { BookRow } from './BookRow'
import { DeleteBookDialog } from './DeleteBookDialog'
import { NewBookDialog } from './NewBookDialog'
import { RenameBookDialog } from './RenameBookDialog'
import { SectionCard } from './SectionCard'

type SectionPart = 'loading' | 'error' | 'admin-only' | 'body'

function sectionPart(state: {
    isReady: boolean
    isError: boolean
    canManage: boolean
}): SectionPart {
    if (state.isError) return 'error'
    if (!state.isReady) return 'loading'
    return state.canManage ? 'body' : 'admin-only'
}

function SectionLoading({ isVisible }: { isVisible: boolean }) {
    if (!isVisible) return null
    return <LoadingState />
}

function SectionError({ isVisible, onRetry }: { isVisible: boolean; onRetry: () => void }) {
    if (!isVisible) return null
    return (
        <View
            accessibilityRole="alert"
            className="items-center gap-3 p-6"
            testID="books-books-error"
        >
            <Text className="text-sm text-foreground">Books could not be loaded.</Text>
            <Button size="sm" variant="outline" testID="books-books-retry" onPress={onRetry}>
                <ButtonText>Retry</ButtonText>
            </Button>
        </View>
    )
}

// The same note and testID as a one-book section's admin-only state (SectionPanel).
function AdminOnlyNote({ isVisible }: { isVisible: boolean }) {
    if (!isVisible) return null
    return (
        <Text
            className="p-6 text-sm text-muted-foreground"
            testID="books-settings-panel-admin-only"
        >
            Only a Books admin can open this section.
        </Text>
    )
}

function NewBookButton({ isVisible, onPress }: { isVisible: boolean; onPress: () => void }) {
    if (!isVisible) return null
    return (
        <Button size="sm" testID="books-book-new" onPress={onPress}>
            <ButtonText>New book</ButtonText>
        </Button>
    )
}

function bookOf(dialog: BookDialog, kind: BookAction) {
    return dialog && dialog.kind === kind ? dialog.book : null
}

function SectionBodyCard({
    isVisible,
    section,
}: {
    isVisible: boolean
    section: ReturnType<typeof useBooksSection>
}) {
    if (!isVisible) return null
    const rows = section.rows.map(row => <BookRow key={row.id} row={row} onAction={section.open} />)
    return (
        <SectionCard>
            <View className="gap-2" testID="books-books">
                <View className="flex-row items-center justify-between">
                    <HelpIcon topic="books:books-and-companies" />
                    <NewBookButton isVisible={section.canCreate} onPress={section.openNew} />
                </View>
                <View>{rows}</View>
            </View>
            <NewBookDialog isVisible={section.dialog?.kind === 'new'} onClose={section.close} />
            <RenameBookDialog book={bookOf(section.dialog, 'rename')} onClose={section.close} />
            <ArchiveBookDialog book={bookOf(section.dialog, 'archive')} onClose={section.close} />
            <DeleteBookDialog book={bookOf(section.dialog, 'delete')} onClose={section.close} />
        </SectionCard>
    )
}

/**
 * Every book the user reads, to create, rename, archive and delete them (a Books admin) or
 * open a book's members (an admin of that book). It spans books, so it reads no one book's
 * access or settings and gates itself on the user's rows in every book.
 */
export function BooksSection() {
    const section = useBooksSection()
    const settled = sectionPart(section)
    // A drawn body stays while a new book's access row loads, so an open dialog is not
    // unmounted under its pending write.
    const wasDrawn = useLastDefined(settled === 'body' ? true : undefined) === true
    const part = settled === 'loading' && wasDrawn ? 'body' : settled
    return (
        <>
            <SectionLoading isVisible={part === 'loading'} />
            <SectionError isVisible={part === 'error'} onRetry={section.retry} />
            <AdminOnlyNote isVisible={part === 'admin-only'} />
            <SectionBodyCard isVisible={part === 'body'} section={section} />
        </>
    )
}
