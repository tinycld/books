import { openPage } from '@tinycld/core/client/lib/open-page'
import { useWorkspaceStore } from '@tinycld/core/client/lib/stores/workspace-store'
import { useThemeColor } from '@tinycld/core/client/lib/use-app-theme'
import { Menu } from '@tinycld/core/client/ui/menu'
import { ChevronsUpDown } from 'lucide-react-native'
import { Pressable, Text } from 'react-native'
import { useBook } from '../../hooks/use-book'
import { type Book, useBooks } from '../../hooks/use-books'
import { bookHref } from '../../lib/book-href'
import { switcherGroups } from '../../lib/book-landing'

interface RowsProps {
    books: Book[]
    currentSlug: string
    onChoose: (slug: string) => void
}

function BookRows({ books, currentSlug, onChoose }: RowsProps) {
    const rows = books.map(book => (
        <Menu.Item
            key={book.id}
            label={book.name}
            description={book.archived ? 'Read only' : undefined}
            isSelected={book.slug === currentSlug}
            onSelect={() => onChoose(book.slug)}
            testID={`books-book-switcher-item-${book.slug}`}
        />
    ))
    return <>{rows}</>
}

function ArchivedGroup(props: RowsProps) {
    if (props.books.length === 0) return null
    return (
        <Menu.Section label="Archived" testID="books-book-switcher-archived">
            <BookRows {...props} />
        </Menu.Section>
    )
}

/** The book of the sidebar, and a menu of the other books. Only with more than one book. */
export function BookSwitcher() {
    const current = useBook()
    const { books } = useBooks()
    const setDrawerOpen = useWorkspaceStore(s => s.setDrawerOpen)
    const color = useThemeColor('muted-foreground')
    if (books.length < 2) return null
    const { open, archived } = switcherGroups(books)
    const choose = (slug: string) => {
        setDrawerOpen(false)
        openPage(bookHref(slug, 'dashboard'))
    }
    const trigger = (
        <Pressable
            testID="books-book-switcher"
            accessibilityRole="button"
            accessibilityLabel={`Book: ${current.name}. Switch book`}
            className="mx-2 mb-1 min-h-11 flex-row items-center gap-2 rounded-md px-3 hover:bg-accent"
        >
            <Text className="flex-1 text-sm font-semibold text-foreground" numberOfLines={1}>
                {current.name}
            </Text>
            <ChevronsUpDown size={14} color={color} />
        </Pressable>
    )
    return (
        <Menu trigger={trigger} title="Switch book" sheetSide="bottom" placement="bottom-start">
            <BookRows books={open} currentSlug={current.slug} onChoose={choose} />
            <ArchivedGroup books={archived} currentSlug={current.slug} onChoose={choose} />
        </Menu>
    )
}
