import { carryIntoOverlays } from '@tinycld/core/client/ui/overlay/carried-contexts'
import { createContext, use } from 'react'
import { bookHref } from '../lib/book-href'

export interface CurrentBook {
    id: string
    slug: string
    name: string
    isArchived: boolean
    defaultLevel: string
}

export const BookContext = createContext<CurrentBook | null>(null)
carryIntoOverlays(BookContext)

/** The book of the screen. It throws outside a book. */
export function useBook(): CurrentBook {
    const book = use(BookContext)
    if (!book) throw new Error('useBook works only inside a book')
    return book
}

export function useBookHref() {
    const { slug } = useBook()
    return (path: string) => bookHref(slug, path)
}
