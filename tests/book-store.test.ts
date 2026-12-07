import { beforeEach, describe, expect, it } from 'vitest'
import { useBookStore } from '~/tinycld/books/stores/book-store'

beforeEach(() => useBookStore.setState(useBookStore.getInitialState(), true))

describe('book store', () => {
    it('remembers the last book per user and the current book', () => {
        useBookStore.getState().enter('u1', { id: 'b1', slug: 'main' })
        useBookStore.getState().enter('u2', { id: 'b2', slug: 'second' })
        const s = useBookStore.getState()
        expect(s.lastSlugByUser).toEqual({ u1: 'main', u2: 'second' })
        expect(s.current).toEqual({ id: 'b2', slug: 'second' })
    })
})
