import { useOrgHref } from '@tinycld/core/lib/org-routes'
import { useWorkspaceStore } from '@tinycld/core/lib/stores/workspace-store'
import { router, useNavigationContainerRef } from 'expo-router'
import { bookPath } from '../lib/book-routes'
import { isSwitcherVisible, switcherGroups } from '../lib/book-switcher'
import { bookSwitchPlan } from '../lib/stack-screens'
import { useBook } from './useBook'
import { useReadableBooks } from './useReadableBooks'
import { popToHeldBook } from './useStackScreens'

// A move to another book's dashboard. It replaces the entry, so Back does not return into
// the other book's screens (Q49). When Books' outer stack already holds that book (a
// cross-book search hit pushed the current book over it), it pops back to it instead, so
// the stack never holds two copies of one book. The phone drawer closes with it.
export function useSwitchBook() {
    const orgHref = useOrgHref()
    const container = useNavigationContainerRef()
    const setDrawerOpen = useWorkspaceStore(state => state.setDrawerOpen)
    return (slug: string) => {
        setDrawerOpen(false)
        const root = container.isReady() ? container.getRootState() : undefined
        const plan = bookSwitchPlan(root, slug)
        if (plan.kind === 'pop') {
            popToHeldBook(container.dispatch, plan, plan.stack, slug)
            return
        }
        router.replace(orgHref(bookPath(slug, 'dashboard')))
    }
}

export function useBookSwitcher() {
    const { books } = useReadableBooks()
    const current = useBook()
    const switchBook = useSwitchBook()

    const choose = (slug: string) => {
        if (slug === current.slug) return
        switchBook(slug)
    }

    return {
        isVisible: isSwitcherVisible(books.length),
        current,
        groups: switcherGroups(books),
        choose,
    }
}
