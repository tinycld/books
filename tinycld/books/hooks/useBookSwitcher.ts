import { useOrgHref } from '@tinycld/core/lib/org-routes'
import { useWorkspaceStore } from '@tinycld/core/lib/stores/workspace-store'
import { router, useNavigationContainerRef } from 'expo-router'
import { bookPath } from '../lib/book-routes'
import { isSwitcherVisible, switcherGroups } from '../lib/book-switcher'
import { bookSwitchPlan } from '../lib/stack-screens'
import { useBook, useOptionalBook } from './useBook'
import { useReadableBooks } from './useReadableBooks'
import { popToHeldBook } from './useStackScreens'

// Opens `path` in the book `slug`, so Books' outer stack never holds two copies of one book
// (D7). When that stack holds a copy of the book below its focused route, it pops back to
// it and pushes `path` there; inside Books that pop already shows the dashboard. Else, in
// the current book it pushes; another book inside Books replaces, so Back does not return
// into the other book's screens (Q49); outside Books (core Settings) it pushes.
export function useOpenInBook() {
    const orgHref = useOrgHref()
    const container = useNavigationContainerRef()
    const current = useOptionalBook()
    return (slug: string, path: string) => {
        const href = orgHref(bookPath(slug, path))
        const root = container.isReady() ? container.getRootState() : undefined
        const plan = bookSwitchPlan(root, slug)
        if (plan.kind === 'pop') {
            if (plan.isShown && path === 'dashboard') {
                popToHeldBook(container.dispatch, plan, plan.stack, slug)
                return
            }
            // The router reads the navigation state when it runs the push. Sent at once, the
            // push can run before the pop lands, and it then pushes a second copy of the book
            // over the one it left. So it waits for the state that the pop makes.
            const off = container.addListener('state', () => {
                off()
                router.push(href)
            })
            popToHeldBook(container.dispatch, plan, plan.stack, slug)
            return
        }
        if (plan.kind === 'replace' && slug !== current?.slug) {
            router.replace(href)
            return
        }
        router.push(href)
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
