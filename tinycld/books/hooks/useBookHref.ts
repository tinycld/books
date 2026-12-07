import { useOrgHref } from '@tinycld/core/lib/org-routes'
import { useUrl } from '@tinycld/core/lib/use-url'
import { useCallback } from 'react'
import { bookPath, bookRelativePath } from '../lib/book-routes'
import { useBook } from './useBook'

// Links inside the current book. `path` is book-relative ('invoices/[id]', '' for the
// book root). The function keeps its identity while the book does, so an effect that
// lists it does not re-run on every render.
export function useBookHref() {
    const orgHref = useOrgHref()
    const { slug } = useBook()
    return useCallback(
        (path: string, params?: Record<string, string>) => orgHref(bookPath(slug, path), params),
        [orgHref, slug]
    )
}

// The current path inside the book, starting with '/' ('/' for the book root).
export function useBookPathname() {
    return bookRelativePath(useUrl().pathname)
}
