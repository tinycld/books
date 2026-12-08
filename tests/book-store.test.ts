import { beforeEach, describe, expect, it } from 'vitest'
import { useBookStore } from '~/tinycld/books/stores/book-store'

beforeEach(() => useBookStore.setState(useBookStore.getInitialState(), true))

describe('book store', () => {
    it('remembers the last book per user and the current book', () => {
        useBookStore.getState().enter('u1', { id: 'b1', slug: 'main' })
        useBookStore.getState().enter('u2', { id: 'b2', slug: 'second' })
        const s = useBookStore.getState()
        expect(s.lastSlugByUser).toEqual({ u1: 'main', u2: 'second' })
        expect(s.current).toEqual({ id: 'b2', slug: 'second', userId: 'u2' })
    })

    it('reports hydrated only after the persisted last books are read', async () => {
        expect(useBookStore.getState().hasHydrated).toBe(false)
        await useBookStore.persist.rehydrate()
        expect(useBookStore.getState().hasHydrated).toBe(true)
    })

    it('does not persist the hydrated flag', () => {
        const persisted = useBookStore.persist.getOptions().partialize?.(useBookStore.getState())
        expect(persisted).toEqual({ lastSlugByUser: {} })
    })

    it('clears the search target when a book is entered', () => {
        useBookStore.getState().markSearchTarget('x')
        useBookStore.getState().enter('u1', { id: 'b1', slug: 'main' })
        expect(useBookStore.getState().searchTargetSlug).toBeNull()
    })

    it('does not persist the search target', () => {
        useBookStore.getState().markSearchTarget('x')
        const persisted = useBookStore.persist.getOptions().partialize?.(useBookStore.getState())
        expect(persisted).toEqual({ lastSlugByUser: {} })
    })
})
