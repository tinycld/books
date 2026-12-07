import { describe, expect, it } from 'vitest'
import { landingState, resolveBookRoute } from '~/tinycld/books/lib/book-route-state'

const MAIN = {
    id: 'book00000000001',
    slug: 'main',
    name: 'Main',
    archived: false,
    default_level: 'none' as const,
}
const SIDE = {
    id: 'book00000000002',
    slug: 'side',
    name: 'Side',
    archived: false,
    default_level: 'bookkeeper' as const,
}
const books = [MAIN, SIDE]

const read = { books, isReady: true, isError: false, hasHydrated: true, lastSlug: undefined }

describe('landingState', () => {
    it('waits for the books and the stored last book', () => {
        expect(landingState({ ...read, isReady: false })).toEqual({ kind: 'loading' })
        expect(landingState({ ...read, hasHydrated: false })).toEqual({ kind: 'loading' })
    })
    it('is an error when the books read failed, also before storage arrives', () => {
        expect(
            landingState({ ...read, isReady: false, isError: true, hasHydrated: false })
        ).toEqual({
            kind: 'error',
        })
    })
    it('gives the last book, else the oldest, else none', () => {
        expect(landingState({ ...read, lastSlug: 'side' })).toEqual({ kind: 'ready', slug: 'side' })
        expect(landingState(read)).toEqual({ kind: 'ready', slug: 'main' })
        expect(landingState({ ...read, books: [] })).toEqual({ kind: 'ready', slug: null })
    })
})

describe('resolveBookRoute', () => {
    const href = '/a/books/side/invoices'
    it('is ready with the URL book', () => {
        expect(resolveBookRoute({ ...read, slug: 'side', href })).toEqual({
            kind: 'ready',
            book: SIDE,
        })
    })
    it('is missing for a slug the user cannot read', () => {
        expect(resolveBookRoute({ ...read, slug: 'other', href })).toEqual({ kind: 'missing' })
    })
    it('is loading, then an error, when the books read fails', () => {
        expect(resolveBookRoute({ ...read, isReady: false, slug: 'side', href })).toEqual({
            kind: 'loading',
        })
        expect(
            resolveBookRoute({ ...read, isReady: false, isError: true, slug: 'side', href })
        ).toEqual({
            kind: 'error',
        })
    })
    it('sends a reserved first segment to the landing book', () => {
        const legacy = { ...read, slug: 'invoices', href: '/a/books/invoices/abc?tab=1' }
        expect(resolveBookRoute(legacy)).toEqual({
            kind: 'legacy',
            href: 'books/main/invoices/abc?tab=1',
        })
        expect(resolveBookRoute({ ...legacy, books: [] })).toEqual({ kind: 'missing' })
        expect(resolveBookRoute({ ...legacy, isError: true })).toEqual({ kind: 'error' })
    })
})
