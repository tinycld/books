import { log } from '@tinycld/core/lib/logger'
import { useOrgHref } from '@tinycld/core/lib/org-routes'
import { useWorkspaceStore } from '@tinycld/core/lib/stores/workspace-store'
import { router, useNavigationContainerRef } from 'expo-router'
import { bookPath } from '../lib/book-routes'
import { isSwitcherVisible, switcherGroups } from '../lib/book-switcher'
import { bookOpenSteps, bookSwitchPlan, pushAfterPopIsSafe, shownPath } from '../lib/stack-screens'
import { useBook, useOptionalBook } from './useBook'
import { useReadableBooks } from './useReadableBooks'
import { dispatchOpenSteps } from './useStackScreens'

// Opens `path` in the book `slug`, so Books' outer stack never holds two copies of one book
// (D7). When that stack holds a copy of the book below its focused route, it pops back to
// it with pinned stack actions (bookOpenSteps). A screen other than the dashboard is then
// pushed by the router at the first navigation state after the pop, only when
// pushAfterPopIsSafe: sent at once, the router reads the state before the pop and pushes a
// second copy. Else, in the current book it pushes; another book inside Books replaces, so
// Back does not return into the other book's screens (Q49); outside Books it pushes.
export function useOpenInBook() {
    const orgHref = useOrgHref()
    const container = useNavigationContainerRef()
    const current = useOptionalBook()
    return (slug: string, path: string) => {
        const href = orgHref(bookPath(slug, path))
        const root = container.isReady() ? container.getRootState() : undefined
        const plan = bookSwitchPlan(root, slug)
        if (plan.kind === 'pop') {
            const steps = bookOpenSteps(plan, path === 'dashboard')
            if (steps.some(step => step.kind === 'push-after-pop')) {
                const shownBefore = shownPath(root)
                // Removed at the first state, the pop's. Should the pop change nothing, the
                // first state is a later move of the person's, and the check refuses it.
                const off = container.addListener('state', () => {
                    off()
                    const isSafe = pushAfterPopIsSafe({
                        root: container.getRootState(),
                        slug,
                        held: plan.held,
                        isShown: plan.entry === null,
                        shownBefore,
                    })
                    // A refusal is an expected race (the person moved in the same frame),
                    // so it is a breadcrumb, not a Sentry event.
                    if (isSafe) router.push(href)
                    else log.info('books.open-in-book', 'the pop did not land; no push', { slug })
                })
            }
            dispatchOpenSteps(container.dispatch, steps, slug)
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
