import { useOrgHref } from '@tinycld/core/lib/org-routes'
import { useUrl } from '@tinycld/core/lib/use-url'
import { useCallback } from 'react'
import { bookPath, bookRelativePath } from '../lib/book-routes'
import { useBook } from './useBook'

// Links inside the current book. `path` is book-relative ('invoices/[id]', '' for the
// book root). The function keeps its identity while the book does, so an effect that
// lists it does not re-run on every render.
type OrgHref = ReturnType<typeof useOrgHref>

export function useBookHref() {
    const orgHref = useOrgHref()
    const { slug } = useBook()
    return useCallback(
        (path: string, params?: Parameters<OrgHref>[1]) => orgHref(bookPath(slug, path), params),
        [orgHref, slug]
    )
}

// The current path inside the book, starting with '/' ('/' for the book root).
export function useBookPathname() {
    return bookRelativePath(useUrl().pathname)
}
