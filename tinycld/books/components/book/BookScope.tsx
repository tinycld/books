import { useAuth } from '@tinycld/core/lib/auth'
import type { ReactNode } from 'react'
import { BookProvider, useOptionalBook } from '../../hooks/useBook'
import { useReadableBooks } from '../../hooks/useReadableBooks'
import { scopeBook } from '../../lib/book-routes'
import { useBookStore } from '../../stores/book-store'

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
    const { books } = useReadableBooks()
    const { user } = useAuth()
    const lastSlug = useBookStore(s => s.lastSlugByUser[user.id])
    const book = scopeBook(books, { slug, lastSlug, pick })
    if (!book) return null
    return <BookProvider book={book}>{children}</BookProvider>
}
