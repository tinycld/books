import { LoadingState } from '@tinycld/core/components/LoadingState'
import { log } from '@tinycld/core/lib/logger'
import { useOrgHref } from '@tinycld/core/lib/org-routes'
import { Button, ButtonText } from '@tinycld/core/ui/button'
import { router } from 'expo-router'
import { useEffect } from 'react'
import { Text, View } from 'react-native'
import { useReadableBooks } from '../../hooks/useReadableBooks'
import { slugLessPath } from '../../lib/book-routes'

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
                style={{ minHeight: 44 }}
                onPress={retry}
            >
                <ButtonText>Retry</ButtonText>
            </Button>
        </View>
    )
}

export function BookMissing({ isVisible }: { isVisible: boolean }) {
    const orgHref = useOrgHref()
    if (!isVisible) return null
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
                style={{ minHeight: 44 }}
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
