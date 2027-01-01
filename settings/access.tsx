import { LoadingState } from '@tinycld/core/client/components/LoadingState'
import { Button, ButtonText } from '@tinycld/core/client/ui/button'
import { Menu } from '@tinycld/core/client/ui/menu'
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
    if (books.length < 2) return null
    const items = books.map(book => (
        <Menu.Item
            key={book.id}
            label={labelOf(book)}
            isSelected={book.id === current.id}
            onSelect={() => onPick(book.id)}
        />
    ))
    const trigger = (
        <Button variant="outline" size="sm" testID="books-settings-book-picker">
            <ButtonText>Book: {labelOf(current)}</ButtonText>
        </Button>
    )
    return (
        <View className="flex-row">
            <Menu trigger={trigger} title="Book" sheetSide="bottom" placement="bottom-start">
                {items}
            </Menu>
        </View>
    )
}

/** The settings of the app have no book in the address, so this screen has a choice of the book. */
export default function AccessSettings() {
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
