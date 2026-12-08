import { describe, expect, it } from 'vitest'
import { bookLandPlan, bookSwitchPlan } from '~/tinycld/books/lib/stack-screens'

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

describe('bookSwitchPlan', () => {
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

    it('pops the Books stack back to a book it already holds', () => {
        expect(bookSwitchPlan(outer(1, [book('main'), book('side')]), 'main')).toEqual({
            kind: 'pop',
            count: 1,
            dashboard: null,
            stack: { source: 'book-side', target: 'books-stack' },
            isShown: true,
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
            isShown: false,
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
