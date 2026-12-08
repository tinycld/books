import { useThemeColor } from '@tinycld/core/lib/use-app-theme'
import { Menu } from '@tinycld/core/ui/menu'
import { ChevronsUpDown } from 'lucide-react-native'
import { Pressable, Text } from 'react-native'
import { useBookSwitcher } from '../../hooks/useBookSwitcher'
import type { ReadableBook } from '../../hooks/useReadableBooks'

interface BookRowsProps {
    books: ReadableBook[]
    currentSlug: string
    onChoose: (slug: string) => void
}

function BookRows({ books, currentSlug, onChoose }: BookRowsProps) {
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

function ArchivedGroup({ isVisible, ...rows }: BookRowsProps & { isVisible: boolean }) {
    if (!isVisible) return null
    return (
        <Menu.Section label="Archived" testID="books-book-switcher-archived">
            <BookRows {...rows} />
        </Menu.Section>
    )
}

// The book the sidebar works in, and a menu of the other books the user can read. Drawn
// only when there is more than one book.
export function BookSwitcher() {
    const { isVisible, current, groups, choose } = useBookSwitcher()
    const color = useThemeColor('muted-foreground')
    if (!isVisible) return null
    const trigger = (
        <Pressable
            testID="books-book-switcher"
            accessibilityRole="button"
            accessibilityLabel={`Book: ${current.name}. Switch book`}
            className="mx-2 mb-1 flex-row items-center gap-2 rounded-md px-3 hover:bg-accent"
            style={{ minHeight: 44 }}
        >
            <Text className="flex-1 text-sm font-semibold text-foreground" numberOfLines={1}>
                {current.name}
            </Text>
            <ChevronsUpDown size={14} color={color} />
        </Pressable>
    )
    return (
        <Menu trigger={trigger} title="Switch book" sheetSide="bottom" placement="bottom-start">
            <BookRows books={groups.open} currentSlug={current.slug} onChoose={choose} />
            <ArchivedGroup
                isVisible={groups.archived.length > 0}
                books={groups.archived}
                currentSlug={current.slug}
                onChoose={choose}
            />
        </Menu>
    )
}
