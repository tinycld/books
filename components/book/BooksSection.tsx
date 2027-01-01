import { HelpIcon } from '@tinycld/core/client/components/help/HelpIcon'
import { LoadingState } from '@tinycld/core/client/components/LoadingState'
import { useShortcutScope } from '@tinycld/core/client/lib/shortcuts/scopes'
import { ShortcutButton } from '@tinycld/core/client/ui/shortcut-button'
import { useState } from 'react'
import { Text, View } from 'react-native'
import { useOwnAccess } from '../../hooks/use-book-access'
import { type Book, useBooks } from '../../hooks/use-books'
import { bookActions } from '../../lib/book-forms'
import { ArchiveBookDialog } from './ArchiveBookDialog'
import { BooksLoadError, OwnAccessError } from './BookFrames'
import { type BookAction, BookRow } from './BookRow'
import { DeleteBookDialog } from './DeleteBookDialog'
import { NewBookDialog } from './NewBookDialog'
import { RenameBookDialog } from './RenameBookDialog'

// A dialog keeps the book as it was when it opened: its delete takes the row away before the answer
type OpenDialog = { kind: 'new' } | { kind: BookAction; book: Book } | null

const bookOf = (dialog: OpenDialog, kind: BookAction) =>
    dialog !== null && dialog.kind === kind ? dialog.book : null

function NewBookButton({ isVisible, onPress }: { isVisible: boolean; onPress: () => void }) {
    const scope = useShortcutScope('list')
    if (!isVisible) return null
    return (
        <ShortcutButton
            testID="books-book-new"
            size="sm"
            label="New book"
            shortcut={{ keys: 'n', scope: 'list' }}
            scopeOwner={scope}
            onPress={onPress}
        />
    )
}

function AdminOnly() {
    return (
        <Text
            className="p-6 text-sm text-muted-foreground"
            testID="books-settings-panel-admin-only"
        >
            Only a Books admin can open this section.
        </Text>
    )
}

/** Each book of the user: a Books admin makes, renames, archives and deletes; the admin of a book opens its members. */
export function BooksSection() {
    const { books, isReady, isError, retry } = useBooks()
    const access = useOwnAccess()
    const [dialog, setDialog] = useState<OpenDialog>(null)
    const close = () => setDialog(null)
    if (isError) return <BooksLoadError onRetry={retry} />
    if (access.isError) return <OwnAccessError onRetry={access.retry} />
    if (!isReady || access.isLoading) return <LoadingState />

    const listed = books.map(book => ({
        book,
        actions: bookActions({
            isBooksAdmin: access.isBooksAdmin,
            isAdminOfBook: access.isAdminOf(book.id),
            bookCount: books.length,
        }),
    }))
    const canManage = access.isBooksAdmin || listed.some(row => row.actions.canManageMembers)
    if (!canManage) return <AdminOnly />
    const rows = listed.map(({ book, actions }) => (
        <BookRow
            key={book.id}
            book={book}
            actions={actions}
            onAction={(kind, of) => setDialog({ kind, book: of })}
        />
    ))
    return (
        <>
            <View className="gap-2" testID="books-books">
                <View className="flex-row items-center justify-between">
                    <HelpIcon topic="books:books-and-companies" />
                    <NewBookButton
                        isVisible={access.isBooksAdmin}
                        onPress={() => setDialog({ kind: 'new' })}
                    />
                </View>
                <View>{rows}</View>
            </View>
            <NewBookDialog isVisible={dialog?.kind === 'new'} books={books} onClose={close} />
            <RenameBookDialog book={bookOf(dialog, 'rename')} onClose={close} />
            <ArchiveBookDialog book={bookOf(dialog, 'archive')} onClose={close} />
            <DeleteBookDialog book={bookOf(dialog, 'delete')} onClose={close} />
        </>
    )
}
