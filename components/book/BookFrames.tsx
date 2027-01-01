import { openPage } from '@tinycld/core/client/lib/open-page'
import { Button, ButtonText } from '@tinycld/core/client/ui/button'
import type { Href } from 'one'
import { Text, View } from 'react-native'
import { booksHome } from '../../lib/book-href'

export function BooksLoadError({ onRetry }: { onRetry: () => void }) {
    return (
        <View
            accessibilityRole="alert"
            testID="books-books-error"
            className="flex-1 items-center justify-center gap-4 p-8"
        >
            <Text className="text-center text-base text-foreground">
                Books could not be loaded.
            </Text>
            <Button testID="books-books-retry" size="sm" variant="outline" onPress={onRetry}>
                <ButtonText>Retry</ButtonText>
            </Button>
        </View>
    )
}

/** The own rows of `book_access` could not be read, so the app does not know what the user may do. */
export function OwnAccessError({ onRetry }: { onRetry: () => void }) {
    return (
        <View
            accessibilityRole="alert"
            testID="books-own-access-error"
            className="items-center gap-4 p-8"
        >
            <Text className="text-center text-base text-foreground">
                Your access could not be loaded.
            </Text>
            <Button testID="books-own-access-retry" size="sm" variant="outline" onPress={onRetry}>
                <ButtonText>Retry</ButtonText>
            </Button>
        </View>
    )
}

/** A book is open, and a later read of the list failed: the shown rows can be old. */
export function BooksReloadError({
    isVisible,
    onRetry,
}: {
    isVisible: boolean
    onRetry: () => void
}) {
    if (!isVisible) return null
    return (
        <View
            accessibilityRole="alert"
            testID="books-books-reload-error"
            className="flex-row flex-wrap items-center justify-center gap-3 border-b border-border bg-surface-secondary p-2"
        >
            <Text className="text-sm text-foreground">
                The list of books could not be refreshed.
            </Text>
            <Button testID="books-books-reload-retry" size="sm" variant="outline" onPress={onRetry}>
                <ButtonText>Retry</ButtonText>
            </Button>
        </View>
    )
}

// A book that the user cannot read and a book that is not there look the same
export function BookMissing() {
    const openBooks = () => openPage(booksHome() as Href, { action: 'replace' })
    return (
        <View testID="books-book-missing" className="flex-1 items-center justify-center gap-4 p-8">
            <Text className="text-center text-base text-foreground">
                This page cannot be opened. The book or the screen may not exist, or you no longer
                have access.
            </Text>
            <Button testID="books-book-missing-open" size="sm" onPress={openBooks}>
                <ButtonText>Open Books</ButtonText>
            </Button>
        </View>
    )
}

export function NoBooks() {
    return (
        <View testID="books-no-books" className="flex-1 items-center justify-center p-8">
            <Text className="text-center text-base text-foreground">
                You cannot open any book. Ask a Books admin for access.
            </Text>
        </View>
    )
}
