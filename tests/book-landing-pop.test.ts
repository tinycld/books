import { describe, expect, it } from 'vitest'
import { bookRoutePopCount } from '~/tinycld/books/lib/stack-screens'

const book = (slug: string) => ({ name: '[bookSlug]', params: { bookSlug: slug } })
const landing = { name: 'index' }

describe('bookRoutePopCount', () => {
    it('pops back to the same book below the landing', () => {
        expect(bookRoutePopCount([book('main'), landing], 1, 'main')).toBe(1)
    })
    it('pops to the nearest copy of that book', () => {
        expect(
            bookRoutePopCount([book('main'), book('side'), book('main'), landing], 3, 'main')
        ).toBe(1)
        expect(bookRoutePopCount([book('main'), book('side'), landing], 2, 'main')).toBe(2)
    })
    it('replaces when no route below shows that book', () => {
        expect(bookRoutePopCount([landing], 0, 'main')).toBe(0)
        expect(bookRoutePopCount([book('side'), landing], 1, 'main')).toBe(0)
    })
    it('looks only below the landing', () => {
        expect(bookRoutePopCount([landing, book('main')], 0, 'main')).toBe(0)
    })
})
