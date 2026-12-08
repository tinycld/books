import { useOrgHref } from '@tinycld/core/lib/org-routes'
import type { SearchRow } from '@tinycld/core/lib/search/types'
import { useUrl } from '@tinycld/core/lib/use-url'
import { useRouter } from 'expo-router'
import { bookPath, bookSlugFromPathname, slugLessPath } from './lib/book-routes'
import { opensOverSameReadView, recordTarget, searchTarget, shownKeyFor } from './lib/search-target'
import { useBookStore } from './stores/book-store'

// Row shaping is the server's job (server/search.go). Selection stays here
// because it needs the router. The palette calls this hook for every package
// while it is open, so it only takes handles. Each hit opens in its own book (the server's
// `fields.book`) by one navigation: a hit of the read view on top replaces it
// (opensOverSameReadView), any other hit navigates. A hit with a book never goes through
// the slug-less route, whose redirect would put a second replace after ours. A hit that
// leaves the book on screen marks the store, so the book it enters says which book it is
// (useEnterBook).
export function useSearchActions() {
    const router = useRouter()
    const orgHref = useOrgHref()
    const { pathname } = useUrl()

    // A hit with no book field, outside a book: the slug-less route opens it in the landing
    // book. No Books screen is on top, so there is no read view to replace.
    const openInLandingBook = (rowId: string) => {
        const record = recordTarget(rowId)
        if (!record) return
        router.navigate(orgHref(slugLessPath(record.path), { id: record.id }))
    }

    return {
        onSelect: (row: SearchRow) => {
            const currentSlug = bookSlugFromPathname(pathname)
            const target = searchTarget(row, currentSlug)
            if (!target) {
                openInLandingBook(row.id)
                return
            }
            if (target.slug !== currentSlug) useBookStore.getState().markSearchTarget(target.slug)
            const href = orgHref(bookPath(target.slug, target.path), {
                id: shownKeyFor(target, pathname),
            })
            if (opensOverSameReadView(target, pathname)) router.replace(href)
            else router.navigate(href)
        },
    }
}
