import { HelpIcon } from '@tinycld/core/client/components/help/HelpIcon'
import { KeyboardScrollView } from '@tinycld/core/client/components/KeyboardScrollView'
import { LoadingState } from '@tinycld/core/client/components/LoadingState'
import { SelectInput, useForm } from '@tinycld/core/client/ui/form'
import { useState } from 'react'
import { Text, View } from 'react-native'
import { AccessSection } from '../components/access/AccessSection'
import { BooksLoadError, NoBooks } from '../components/book/BookFrames'
import { BookScope } from '../components/book/BookScope'
import { type Book, useBooks } from '../hooks/use-books'
import { landingBook } from '../lib/book-landing'
import { useBookStore } from '../stores/book-store'

const labelOf = (book: Book) => (book.archived ? `${book.name} (archived)` : book.name)

function BookPicker({
    books,
    current,
    onPick,
}: {
    books: Book[]
    current: Book
    onPick: (id: string) => void
}) {
    // The shown book feeds the form, so the field follows when that book goes away
    const { control } = useForm({ values: { book: current.id } })
    if (books.length < 2) return null
    const options = books.map(book => ({ value: book.id, label: labelOf(book) }))
    return (
        <View className="flex-row items-center gap-2">
            <View className="flex-1">
                <SelectInput
                    control={control}
                    name="book"
                    label="Book"
                    options={options}
                    onValueChange={onPick}
                    testID="books-settings-book-picker"
                />
            </View>
            <HelpIcon topic="books:books-and-companies" />
        </View>
    )
}

/** The settings of the app have no book in the address, so this screen has a choice of the book. */
function PickedBookAccess() {
    const { books, isReady, isError, retry } = useBooks()
    const last = useBookStore(s => s.lastSlug)
    const [pickedId, setPickedId] = useState<string | null>(null)
    if (isError) return <BooksLoadError onRetry={retry} />
    if (!isReady) return <LoadingState />
    const current = books.find(book => book.id === pickedId) ?? landingBook(books, last)
    if (!current) return <NoBooks />
    return (
        <View className="gap-3" testID="books-settings-panel">
            <BookPicker books={books} current={current} onPick={setPickedId} />
            <Text className="text-sm font-semibold text-foreground">{current.name}</Text>
            <BookScope key={current.id} book={current}>
                <AccessSection />
            </BookScope>
        </View>
    )
}

export default function AccessSettings() {
    // Core gives a panel of a package no scroll view of its own
    return (
        <KeyboardScrollView contentContainerClassName="p-4">
            <PickedBookAccess />
        </KeyboardScrollView>
    )
}
