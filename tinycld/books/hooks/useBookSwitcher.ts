import { useOrgHref } from '@tinycld/core/lib/org-routes'
import { useWorkspaceStore } from '@tinycld/core/lib/stores/workspace-store'
import { router, useNavigationContainerRef } from 'expo-router'
import { bookPath } from '../lib/book-routes'
import { isSwitcherVisible, switcherGroups } from '../lib/book-switcher'
import { bookSwitchPlan } from '../lib/stack-screens'
import { useBook, useOptionalBook } from './useBook'
import { useReadableBooks } from './useReadableBooks'
import { popToHeldBook } from './useStackScreens'

// Opens `path` in the book `slug`. In the current book it pushes. Inside Books, another
// book uses the switcher's plan: pop back to a held copy, else replace, so the outer stack
// never holds two copies of one book (D7), and Back does not return into the other book's
// screens (Q49). Outside Books (core Settings) no Books stack is shown, so it pushes.
export function useOpenInBook() {
    const orgHref = useOrgHref()
    const container = useNavigationContainerRef()
    const current = useOptionalBook()
    return (slug: string, path: string) => {
        const href = orgHref(bookPath(slug, path))
        const root = container.isReady() ? container.getRootState() : undefined
        const plan = bookSwitchPlan(root, slug)
        if (plan.kind === 'outside' || slug === current?.slug) {
            router.push(href)
            return
        }
        if (plan.kind === 'replace') {
            router.replace(href)
            return
        }
        popToHeldBook(container.dispatch, plan, plan.stack, slug)
        // The pop already shows the book's dashboard.
        if (path !== 'dashboard') router.push(href)
    }
}

// A move to another book's dashboard. The phone drawer closes with it.
export function useSwitchBook() {
    const openInBook = useOpenInBook()
    const setDrawerOpen = useWorkspaceStore(state => state.setDrawerOpen)
    return (slug: string) => {
        setDrawerOpen(false)
        openInBook(slug, 'dashboard')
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
