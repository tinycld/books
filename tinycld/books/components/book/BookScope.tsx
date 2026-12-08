import type { ReactNode } from 'react'
import { BookProvider, useOptionalBook } from '../../hooks/useBook'
import { useScopedBook } from '../../hooks/useScopedBook'
import { BooksLoadError } from './BookFrames'

type BookPick = 'current' | 'first'

// Gives a Books surface outside the book routes (sidebar, settings, widgets) a book.
// Inside a book it changes nothing. `slug` lets a caller that can read the URL follow
// the URL's book.
export function BookScope({
    pick = 'current',
    slug,
    children,
}: {
    pick?: BookPick
    slug?: string | null
    children: ReactNode
}) {
    const book = useOptionalBook()
    if (book) return children
    return (
        <ResolvedBookScope pick={pick} slug={slug}>
            {children}
        </ResolvedBookScope>
    )
}

function ResolvedBookScope({
    pick,
    slug,
    children,
}: {
    pick: BookPick
    slug?: string | null
    children: ReactNode
}) {
    const { book, isError } = useScopedBook({ slug, pick })
    if (!book) return <BooksLoadError isVisible={isError} />
    // Keyed by book so a switch (storage arriving, the URL's book changing) remounts the
    // children instead of leaving one book's form and query state under another book's id.
    return (
        <BookProvider key={book.id} book={book}>
            {children}
        </BookProvider>
    )
}
