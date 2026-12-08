import { describe, expect, it } from 'vitest'
import { isSwitcherVisible, switcherGroups } from '~/tinycld/books/lib/book-switcher'

const book = (slug: string, sort: number, archived = false) => ({
    id: slug,
    slug,
    name: slug.toUpperCase(),
    archived,
    sort,
})

describe('switcherGroups', () => {
    it('puts archived books in their own group, each by sort then name', () => {
        const g = switcherGroups([
            book('b', 2),
            book('old', 0, true),
            book('a', 2),
            book('main', 1),
        ])
        expect(g.open.map(b => b.slug)).toEqual(['main', 'a', 'b'])
        expect(g.archived.map(b => b.slug)).toEqual(['old'])
    })
})

describe('isSwitcherVisible', () => {
    it('hides the switcher for one book or none', () => {
        expect(isSwitcherVisible(0)).toBe(false)
        expect(isSwitcherVisible(1)).toBe(false)
        expect(isSwitcherVisible(2)).toBe(true)
    })
})
