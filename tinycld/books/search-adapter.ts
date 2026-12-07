import { useOrgHref } from '@tinycld/core/lib/org-routes'
import type { SearchRow } from '@tinycld/core/lib/search/types'
import { useUrl } from '@tinycld/core/lib/use-url'
import { useRouter } from 'expo-router'
import { slugLessPath } from './lib/book-routes'
import { opensOverSameReadView, searchTarget, shownKeyFor } from './lib/search-target'

// Row shaping is the server's job (server/search.go). Selection stays here
// because it needs the router. The palette calls this hook for every package
// while it is open, so it only takes handles. A hit of the read view on top
// replaces it (opensOverSameReadView); any other hit navigates. The palette is outside
// any book, so the href has no slug: the legacy route opens it in the current book.
export function useSearchActions() {
    const router = useRouter()
    const orgHref = useOrgHref()
    const { pathname } = useUrl()

    return {
        onSelect: (row: SearchRow) => {
            const target = searchTarget(row.id)
            if (!target) return
            const href = orgHref(slugLessPath(target.path), { id: shownKeyFor(target, pathname) })
            if (opensOverSameReadView(target, pathname)) router.replace(href)
            else router.navigate(href)
        },
    }
}
