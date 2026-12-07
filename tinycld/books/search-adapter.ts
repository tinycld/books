import { useOrgHref } from '@tinycld/core/lib/org-routes'
import type { SearchRow } from '@tinycld/core/lib/search/types'
import { useUrl } from '@tinycld/core/lib/use-url'
import { useRouter } from 'expo-router'
import { bookPath, slugLessPath } from './lib/book-routes'
import { opensOverSameReadView, searchTarget, shownKeyFor } from './lib/search-target'
import { useBookStore } from './stores/book-store'

// Row shaping is the server's job (server/search.go). Selection stays here
// because it needs the router. The palette calls this hook for every package
// while it is open, so it only takes handles. A hit of the read view on top
// replaces it (opensOverSameReadView); any other hit navigates. The palette is outside
// any book, so the hit opens in the store's current book: through the slug-less route it
// would land in a second copy of that book, over which Back and the back links no longer
// see the screens the person came from. With no book entered yet, the slug-less route
// opens it in the landing book.
export function useSearchActions() {
    const router = useRouter()
    const orgHref = useOrgHref()
    const { pathname } = useUrl()
    const slug = useBookStore(s => s.current?.slug)

    return {
        onSelect: (row: SearchRow) => {
            const target = searchTarget(row.id)
            if (!target) return
            const path = slug ? bookPath(slug, target.path) : slugLessPath(target.path)
            const href = orgHref(path, { id: shownKeyFor(target, pathname) })
            if (opensOverSameReadView(target, pathname)) router.replace(href)
            else router.navigate(href)
        },
    }
}
