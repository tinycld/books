import { describe, expect, it } from 'vitest'
import {
    isSwitcherVisible,
    showsBookPicker,
    switcherGroups,
} from '~/tinycld/books/lib/book-switcher'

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
            book('old', 3, true),
            book('a', 2),
            book('older', 1, true),
            book('main', 1),
        ])
        expect(g.open.map(b => b.slug)).toEqual(['main', 'a', 'b'])
        expect(g.archived.map(b => b.slug)).toEqual(['older', 'old'])
    })
})

describe('isSwitcherVisible', () => {
    it('hides the switcher for one book or none', () => {
        expect(isSwitcherVisible(0)).toBe(false)
        expect(isSwitcherVisible(1)).toBe(false)
        expect(isSwitcherVisible(2)).toBe(true)
    })
})

describe('showsBookPicker', () => {
    it('hides the book picker of a core Settings panel for one book or none', () => {
        expect(showsBookPicker(0)).toBe(false)
        expect(showsBookPicker(1)).toBe(false)
        expect(showsBookPicker(2)).toBe(true)
    })
})
