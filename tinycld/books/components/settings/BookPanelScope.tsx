import { HelpIcon } from '@tinycld/core/components/help/HelpIcon'
import { SelectInput } from '@tinycld/core/ui/form'
import type { ReactNode } from 'react'
import { View } from 'react-native'
import { BookProvider, useOptionalBook } from '../../hooks/useBook'
import { useBookPanelScope } from '../../hooks/useBookPanelScope'
import { BooksLoadError } from '../book/BookFrames'
import { PanelScroller } from './SectionPanel'

type PanelScope = ReturnType<typeof useBookPanelScope>

function BookPicker({ scope }: { scope: PanelScope }) {
    if (!scope.showsPicker) return null
    return (
        <View className="flex-row items-center gap-2 bg-background px-4 pt-4">
            <View className="flex-1">
                <SelectInput
                    control={scope.control}
                    name="slug"
                    label="Book"
                    options={scope.options}
                    testID="books-settings-book-picker"
                />
            </View>
            <HelpIcon topic="books:books-and-companies" />
        </View>
    )
}

// The frame sits in the panel scroller, like every panel body, so it has the panel's layout
// and a test id that tells it from the frame of the Books sidebar, which stays mounted
// behind core Settings.
function PanelLoadError({ isVisible }: { isVisible: boolean }) {
    if (!isVisible) return null
    return (
        <PanelScroller>
            <BooksLoadError isVisible />
        </PanelScroller>
    )
}

function PickedBookPanel({ children }: { children: ReactNode }) {
    const scope = useBookPanelScope()
    if (!scope.book) return <PanelLoadError isVisible={scope.isError} />
    // Keyed by book so a pick remounts the panel instead of leaving one book's form state
    // under another book's id.
    return (
        <View className="flex-1">
            <BookPicker scope={scope} />
            <BookProvider key={scope.book.id} book={scope.book}>
                {children}
            </BookProvider>
        </View>
    )
}

// A Books settings panel's book. Inside a book (the Books settings screen) the panel works in
// that book. In core Settings, which has no book in its URL, the panel shows the current book
// and, when the user reads two or more books, a picker for another.
export function BookPanelScope({ children }: { children: ReactNode }) {
    const book = useOptionalBook()
    if (book) return children
    return <PickedBookPanel>{children}</PickedBookPanel>
}
