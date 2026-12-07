import { Drawer } from '@tinycld/core/ui/drawer'
import type { ComponentProps, ReactNode } from 'react'
import { BookProvider, type CurrentBook, useOptionalBook } from '../../hooks/useBook'

function KeepBook({ book, children }: { book: CurrentBook | null; children: ReactNode }) {
    if (!book) return children
    return <BookProvider book={book}>{children}</BookProvider>
}

// core's Drawer renders an overlay drawer's content at gluestack's portal host, outside
// the book's BookProvider, so a Books screen inside it would find no book. This drawer
// hands the book on to its content.
export function BookDrawer({ children, ...props }: ComponentProps<typeof Drawer>) {
    const book = useOptionalBook()
    return (
        <Drawer {...props}>
            <KeepBook book={book}>{children}</KeepBook>
        </Drawer>
    )
}
