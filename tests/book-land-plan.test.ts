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
    const outer = (index: number, routes: ReturnType<typeof book>[]) => ({
        index: 0,
        routes: [
            {
                key: 'app',
                name: 'a',
                state: {
                    index: 0,
                    routes: [
                        {
                            key: 'books',
                            name: 'books',
                            state: { key: 'books-stack', index, routes },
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
        })
    })
    it('replaces when the Books stack does not hold the book', () => {
        expect(bookSwitchPlan(outer(0, [book('main')]), 'side')).toEqual({ kind: 'replace' })
    })
    it('is outside when no book is focused', () => {
        expect(bookSwitchPlan({ index: 0, routes: [landing] }, 'main')).toEqual({ kind: 'outside' })
        expect(bookSwitchPlan(undefined, 'main')).toEqual({ kind: 'outside' })
        const settings = {
            index: 0,
            routes: [{ key: 'app', name: 'a', state: { index: 0, routes: [landing] } }],
        }
        expect(bookSwitchPlan(settings, 'main')).toEqual({ kind: 'outside' })
    })
})
