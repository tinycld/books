import { Stack, useLocalSearchParams } from 'expo-router'
import { View } from 'react-native'
import {
    BookLoading,
    BookMissing,
    BooksLoadError,
    BooksReadErrorBanner,
} from '../../components/book/BookFrames'
import { NewFab } from '../../components/NewFab'
import { CustomizeShortcutsDialog } from '../../components/sidebar/CustomizeShortcutsDialog'
import { BookProvider, type CurrentBook } from '../../hooks/useBook'
import { useBookRoute, useDeletedBookTarget, useEnterBook } from '../../hooks/useBookRoute'
import { useReleaseLeavingBook } from '../../hooks/useReleaseLeavingBook'
import { useLandOnBook, useLandOnHref } from '../../hooks/useStackScreens'

// The stack is keyed by book so a switch remounts it instead of keeping one book's
// screens and their state under another book.
function BookStack({ book }: { book: CurrentBook | null }) {
    if (!book) return null
    return (
        <BookProvider book={book}>
            <View className="flex-1">
                <Stack key={book.id} screenOptions={{ headerShown: false }} />
                <NewFab />
                <CustomizeShortcutsDialog />
            </View>
        </BookProvider>
    )
}

// One book's screens, for the URL's book slug. An old slug-less link lands here with a
// route name in the slug's place and is sent on to the landing book.
//
// The root's test id names the URL's slug, one root per entry of Books' outer stack, so an
// e2e can count the copies of a book there. Not on BookStack: a held book (under a
// cross-book search hit) drops its stack, and a copy that is not entered must count too.
export default function BookLayout() {
    const { bookSlug } = useLocalSearchParams<{ bookSlug: string }>()
    const route = useBookRoute(bookSlug)
    const book = route.kind === 'ready' ? route.book : null
    const isEntered = useEnterBook(book)
    const legacyHref = route.kind === 'legacy' ? route.href : null
    useLandOnHref(legacyHref)
    useReleaseLeavingBook(bookSlug)
    // A book deleted on this device goes to another book when its layout is shown.
    const deletedTarget = useDeletedBookTarget(bookSlug, route)
    useLandOnBook(deletedTarget)
    const stackBook = isEntered ? book : null
    const isMoving = deletedTarget !== null
    const isLoading = route.kind === 'loading' || (book !== null && !isEntered) || isMoving
    const isMissing = route.kind === 'missing' && !isMoving
    const isError = route.kind === 'error'
    const showsReadError = route.kind === 'ready' && route.readError === true && stackBook !== null
    return (
        <View className="flex-1" testID={`books-book-stack-${bookSlug}`}>
            <BookLoading isVisible={isLoading} />
            <BooksLoadError isVisible={isError} />
            <BookMissing isVisible={isMissing} />
            <BooksReadErrorBanner isVisible={showsReadError} />
            <BookStack book={stackBook} />
        </View>
    )
}
