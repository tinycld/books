import { LoadingState } from '@tinycld/core/components/LoadingState'
import { log } from '@tinycld/core/lib/logger'
import { useOrgHref } from '@tinycld/core/lib/org-routes'
import { Button, ButtonText } from '@tinycld/core/ui/button'
import { router } from 'expo-router'
import { useEffect } from 'react'
import { Text, View } from 'react-native'
import { useReadableBooks } from '../../hooks/useReadableBooks'
import { slugLessPath } from '../../lib/book-routes'
import { useBookStore } from '../../stores/book-store'

export function BookLoading({ isVisible }: { isVisible: boolean }) {
    if (!isVisible) return null
    return <LoadingState />
}

// The readable-books read failed. Every Books URL waits on it, so the frame stands in for
// all of Books until a Retry loads it.
export function BooksLoadError({ isVisible }: { isVisible: boolean }) {
    if (!isVisible) return null
    return <BooksLoadErrorFrame />
}

function BooksLoadErrorFrame() {
    const { retry } = useReadableBooks()
    // An effect, because it reports to the logger (an external system) once per failure
    // shown, not on every render.
    useEffect(() => {
        log.error('books.books', 'the readable books did not load')
    }, [])
    return (
        <View
            accessibilityRole="alert"
            testID="books-books-error"
            className="flex-1 items-center justify-center gap-4 p-8"
        >
            <Text className="text-center text-base text-foreground">
                Books could not be loaded.
            </Text>
            <Button
                testID="books-books-retry"
                size="sm"
                variant="outline"
                className="min-h-11"
                onPress={retry}
            >
                <ButtonText>Retry</ButtonText>
            </Button>
        </View>
    )
}

// A reload of the readable books failed while a book is open. The book's screens stay
// (lib/book-route-state.ts resolveBookRoute), so this line sits above them instead of
// replacing them, and a form being typed is not lost.
export function BooksReadErrorBanner({ isVisible }: { isVisible: boolean }) {
    if (!isVisible) return null
    return <BooksReadErrorLine />
}

function BooksReadErrorLine() {
    const { retry } = useReadableBooks()
    // An effect, because it reports to the logger (an external system) once per failure.
    useEffect(() => {
        log.error('books.books', 'the readable books did not reload')
    }, [])
    return (
        <View
            accessibilityRole="alert"
            testID="books-books-reload-error"
            className="flex-row items-center gap-3 border-b border-border bg-background px-4 py-2"
        >
            <Text className="flex-1 text-sm text-foreground">
                The list of books could not be refreshed.
            </Text>
            <Button
                testID="books-books-reload-retry"
                size="sm"
                variant="outline"
                className="min-h-11"
                onPress={retry}
            >
                <ButtonText>Retry</ButtonText>
            </Button>
        </View>
    )
}

export function BookMissing({ isVisible }: { isVisible: boolean }) {
    if (!isVisible) return null
    return <BookMissingFrame />
}

function BookMissingFrame() {
    const orgHref = useOrgHref()
    // A search hit into a book the person cannot open enters no book, so the hit's flag is
    // cleared here; else the next real switch would say "Opened in …". An effect, because it
    // writes an external store.
    useEffect(() => {
        useBookStore.setState({ openedFromSearch: false })
    }, [])
    const openBooks = () => router.replace(orgHref(slugLessPath('')))
    return (
        <View testID="books-book-missing" className="flex-1 items-center justify-center gap-4 p-8">
            <Text className="text-center text-base text-foreground">
                This page cannot be opened. The book or the screen may not exist, or you no longer
                have access.
            </Text>
            <Button
                testID="books-book-missing-open"
                size="sm"
                className="min-h-11"
                onPress={openBooks}
            >
                <ButtonText>Open Books</ButtonText>
            </Button>
        </View>
    )
}

export function NoBooks({ isVisible }: { isVisible: boolean }) {
    if (!isVisible) return null
    return (
        <View testID="books-no-books" className="flex-1 items-center justify-center p-8">
            <Text className="text-center text-base text-foreground">
                You cannot open any book. Ask a Books admin for access.
            </Text>
        </View>
    )
}
