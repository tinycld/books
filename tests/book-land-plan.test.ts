import { describe, expect, it } from 'vitest'
import {
    bookLandPlan,
    bookOpenSteps,
    bookSwitchPlan,
    pushAfterPopIsSafe,
    shownPath,
} from '~/tinycld/books/lib/stack-screens'

const book = (
    slug: string,
    child?: { key: string; index: number; routes: { key: string; name: string }[] }
) => ({
    key: `book-${slug}`,
    name: '[bookSlug]',
    params: { bookSlug: slug },
    state: child,
})
const landing = { key: 'landing', name: 'index' }

describe('bookLandPlan', () => {
    it('replaces when no route below holds the book', () => {
        expect(bookLandPlan({ index: 1, routes: [book('side'), landing] }, 'main')).toEqual({
            kind: 'replace',
        })
    })
    it('pops to the held book and shows its dashboard in its own stack', () => {
        const child = {
            key: 'main-stack',
            index: 1,
            routes: [
                { key: 'd', name: 'dashboard' },
                { key: 'inv', name: 'invoices' },
            ],
        }
        expect(bookLandPlan({ index: 1, routes: [book('main', child), landing] }, 'main')).toEqual({
            kind: 'pop',
            count: 1,
            dashboard: { source: 'inv', target: 'main-stack' },
        })
    })
    it('pops with no dashboard move when the held book has no stack', () => {
        expect(bookLandPlan({ index: 1, routes: [book('main'), book('side')] }, 'main')).toEqual({
            kind: 'pop',
            count: 1,
            dashboard: null,
        })
    })
})

// The package tabs: Books (with its outer stack) and core Settings; `tab` is the shown one.
const outer = (
    index: number,
    routes: ReturnType<typeof book>[],
    tab: 'books' | 'settings' = 'books',
    isKeyed = true
) => ({
    index: 0,
    routes: [
        {
            key: 'app',
            name: 'a',
            state: {
                key: 'tabs',
                index: tab === 'books' ? 0 : 1,
                routes: [
                    {
                        key: 'books',
                        name: 'books',
                        state: { key: isKeyed ? 'books-stack' : undefined, index, routes },
                    },
                    {
                        key: 'settings',
                        name: 'settings',
                        state: { index: 0, routes: [landing] },
                    },
                ],
            },
        },
    ],
})

describe('bookSwitchPlan', () => {
    it('pops the Books stack back to a book it already holds', () => {
        expect(bookSwitchPlan(outer(1, [book('main'), book('side')]), 'main')).toEqual({
            kind: 'pop',
            count: 1,
            dashboard: null,
            stack: { source: 'book-side', target: 'books-stack' },
            held: 'book-main',
            entry: null,
        })
    })
    it('replaces when the Books stack does not hold the book', () => {
        expect(bookSwitchPlan(outer(0, [book('main')]), 'side')).toEqual({ kind: 'replace' })
    })
    it('replaces inside Books when the stack has no keys yet', () => {
        const routes = [book('main'), book('side')]
        expect(bookSwitchPlan(outer(1, routes, 'books', false), 'main')).toEqual({
            kind: 'replace',
        })
    })
    it('from another package, pops the hidden Books stack back to a copy of the book', () => {
        const routes = [book('main'), book('side')]
        expect(bookSwitchPlan(outer(1, routes, 'settings'), 'main')).toEqual({
            kind: 'pop',
            count: 1,
            dashboard: null,
            stack: { source: 'book-side', target: 'books-stack' },
            held: 'book-main',
            entry: { name: 'books', target: 'tabs' },
        })
    })
    it('from another package, is outside when the Books stack holds no copy below its top', () => {
        const routes = [book('main'), book('side')]
        expect(bookSwitchPlan(outer(1, routes, 'settings'), 'side')).toEqual({ kind: 'outside' })
        expect(bookSwitchPlan(outer(0, [book('main')], 'settings'), 'side')).toEqual({
            kind: 'outside',
        })
    })
    it('is outside when no book is focused and no Books stack is mounted', () => {
        expect(bookSwitchPlan({ index: 0, routes: [landing] }, 'main')).toEqual({ kind: 'outside' })
        expect(bookSwitchPlan(undefined, 'main')).toEqual({ kind: 'outside' })
        const settings = {
            index: 0,
            routes: [{ key: 'app', name: 'a', state: { index: 0, routes: [landing] } }],
        }
        expect(bookSwitchPlan(settings, 'main')).toEqual({ kind: 'outside' })
    })
})

describe('bookOpenSteps', () => {
    const stack = { source: 'book-side', target: 'books-stack' }
    const dashboard = { source: 'inv', target: 'main-stack' }
    const pop = (entry: { name: string; target: string } | null, held = dashboard) => ({
        kind: 'pop' as const,
        count: 1,
        dashboard: held,
        stack,
        held: 'book-main',
        entry,
    })

    it('in Books, the dashboard is the pinned pop and popTo, with nothing after', () => {
        expect(bookOpenSteps(pop(null), true)).toEqual([
            { kind: 'pop', count: 1, pinned: stack },
            { kind: 'dashboard', pinned: dashboard },
        ])
    })
    it('from another package, the dashboard brings Books to the front with a pinned move', () => {
        const entry = { name: 'books', target: 'tabs' }
        expect(bookOpenSteps(pop(entry), true)).toEqual([
            { kind: 'pop', count: 1, pinned: stack },
            { kind: 'dashboard', pinned: dashboard },
            { kind: 'entry', name: 'books', target: 'tabs' },
        ])
    })
    it('another screen is pushed after the pop, which also brings Books to the front', () => {
        const entry = { name: 'books', target: 'tabs' }
        expect(bookOpenSteps(pop(entry), false)).toEqual([
            { kind: 'pop', count: 1, pinned: stack },
            { kind: 'dashboard', pinned: dashboard },
            { kind: 'push-after-pop' },
        ])
    })
})

describe('pushAfterPopIsSafe', () => {
    const shown = { slug: 'main', held: 'book-main', isShown: true, shownBefore: '' }

    it('pushes in Books once the pop landed in the book', () => {
        expect(pushAfterPopIsSafe({ ...shown, root: outer(0, [book('main')]) })).toBe(true)
    })
    it('does not push when the top is another copy of the book, not the held one', () => {
        const other = { ...book('main'), key: 'book-main-2' }
        expect(pushAfterPopIsSafe({ ...shown, root: outer(0, [other]) })).toBe(false)
    })
    it('does not push when the copy is still below the top', () => {
        const root = outer(1, [book('main'), book('side')])
        expect(pushAfterPopIsSafe({ ...shown, root })).toBe(false)
    })
    it('does not push when the person left Books', () => {
        const root = outer(0, [book('main')], 'settings')
        expect(pushAfterPopIsSafe({ ...shown, root })).toBe(false)
        expect(pushAfterPopIsSafe({ ...shown, root: undefined })).toBe(false)
    })
    it('from another package, pushes only while the same screen is shown', () => {
        const before = outer(1, [book('main'), book('side')], 'settings')
        const root = outer(0, [book('main')], 'settings')
        const hidden = {
            slug: 'main',
            held: 'book-main',
            isShown: false,
            shownBefore: shownPath(before),
        }
        expect(pushAfterPopIsSafe({ ...hidden, root })).toBe(true)
        expect(pushAfterPopIsSafe({ ...hidden, root: before })).toBe(false)
        const moved = outer(0, [book('main')], 'settings')
        moved.routes[0].state.routes[1].state.routes = [{ key: 'mail', name: 'mail' }]
        expect(pushAfterPopIsSafe({ ...hidden, root: moved })).toBe(false)
    })
})

describe('shownPath', () => {
    it('names the focused route keys from the root down', () => {
        expect(shownPath(outer(1, [book('main'), book('side')]))).toBe('app/books/book-side')
        expect(shownPath(outer(0, [book('main')], 'settings'))).toBe('app/settings/landing')
        expect(shownPath(undefined)).toBe('')
    })
})
