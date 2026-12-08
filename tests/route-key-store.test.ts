import { beforeEach, describe, expect, it } from 'vitest'
import { useBookStore } from '~/tinycld/books/stores/book-store'
import { recordIdForKey, useRouteKeyStore } from '~/tinycld/books/stores/route-key-store'

beforeEach(() => {
    useRouteKeyStore.setState(useRouteKeyStore.getInitialState(), true)
    useBookStore.setState(useBookStore.getInitialState(), true)
})

describe('route key store', () => {
    it('keeps one number per book', () => {
        useRouteKeyStore.getState().remember('bookA', 'invoices/[id]', '1001', 'invA')
        useRouteKeyStore.getState().remember('bookB', 'invoices/[id]', '1001', 'invB')
        useBookStore.setState({ current: { id: 'bookB', slug: 'b', userId: 'u1' } })
        expect(recordIdForKey('invoices/[id]', '1001')).toBe('invB')
    })

    it('gives the key back when the current book has not read it', () => {
        useRouteKeyStore.getState().remember('bookA', 'invoices/[id]', '1001', 'invA')
        useBookStore.setState({ current: { id: 'bookB', slug: 'b', userId: 'u1' } })
        expect(recordIdForKey('invoices/[id]', '1001')).toBe('1001')
    })
})
