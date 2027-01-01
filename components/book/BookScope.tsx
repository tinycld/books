import type { ReactNode } from 'react'
import { BookContext } from '../../hooks/use-book'
import type { Book } from '../../hooks/use-books'

export function BookScope({ book, children }: { book: Book; children: ReactNode }) {
    const value = {
        id: book.id,
        slug: book.slug,
        name: book.name,
        isArchived: book.archived === true,
        defaultLevel: book.default_level,
    }
    return <BookContext.Provider value={value}>{children}</BookContext.Provider>
}
