import { registerOpenTarget } from '@tinycld/core/reports/lib/report-hosts'
import { type ReactNode, useEffect } from 'react'
import { withBookSlug } from './lib/book-routes'
import { useBookStore } from './stores/book-store'

interface Props {
    children: ReactNode
}

// A Books report row opens a target the server built with no book. Core puts the current
// book in before it opens one, so the row opens inside the book already shown instead of
// through the slug-less route, which would stack a second copy of that book. Read at each
// open: a book switch remounts the Books stack and changes the store's current book.
function openInCurrentBook(path: string) {
    const slug = useBookStore.getState().current?.slug
    return slug ? withBookSlug(path, slug) : path
}

// Core mounts it around the whole package area, so the rewrite holds on core's report
// screens too.
export default function BooksProvider({ children }: Props) {
    useEffect(() => registerOpenTarget('books', openInCurrentBook), [])
    return <>{children}</>
}
