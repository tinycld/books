import { useOrgHref } from '@tinycld/core/lib/org-routes'
import { useWorkspaceStore } from '@tinycld/core/lib/stores/workspace-store'
import { router } from 'expo-router'
import { bookPath } from '../lib/book-routes'
import { isSwitcherVisible, switcherGroups } from '../lib/book-switcher'
import { useBook } from './useBook'
import { useReadableBooks } from './useReadableBooks'

export function useBookSwitcher() {
    const { books } = useReadableBooks()
    const current = useBook()
    const orgHref = useOrgHref()
    const setDrawerOpen = useWorkspaceStore(state => state.setDrawerOpen)

    // A switch opens the new book's dashboard and replaces the entry, so Back does not
    // return into the other book's screens (Q49). The phone drawer closes with it.
    const choose = (slug: string) => {
        if (slug === current.slug) return
        setDrawerOpen(false)
        router.replace(orgHref(bookPath(slug, 'dashboard')))
    }

    return {
        isVisible: isSwitcherVisible(books.length),
        current,
        groups: switcherGroups(books),
        choose,
    }
}
