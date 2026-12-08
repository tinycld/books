import { describe, expect, it } from 'vitest'
import {
    deletedBookTarget,
    holdLeavingBook,
    landingState,
    nextHeldBook,
    resolveBookRoute,
    scopedBookState,
} from '~/tinycld/books/lib/book-route-state'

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
    it('keeps the resolved book when a later read fails, and marks the failure', () => {
        const failed = { ...read, books: [], isReady: false, isError: true, slug: 'side', href }
        expect(resolveBookRoute({ ...failed, heldBook: SIDE })).toEqual({
            kind: 'ready',
            book: SIDE,
            readError: true,
        })
    })
    it('keeps the resolved book while the read reloads', () => {
        const reloading = { ...read, books: [], isReady: false, slug: 'side', href }
        expect(resolveBookRoute({ ...reloading, heldBook: SIDE })).toEqual({
            kind: 'ready',
            book: SIDE,
        })
    })
    it('holds no other book than the URL book', () => {
        const failed = { ...read, isReady: false, isError: true, slug: 'side', href }
        expect(resolveBookRoute({ ...failed, heldBook: MAIN })).toEqual({ kind: 'error' })
        const reloading = { ...read, isReady: false, slug: 'side', href }
        expect(resolveBookRoute({ ...reloading, heldBook: MAIN })).toEqual({ kind: 'loading' })
    })
    it('follows a settled read over the held book', () => {
        expect(resolveBookRoute({ ...read, slug: 'side', href, heldBook: SIDE })).toEqual({
            kind: 'ready',
            book: SIDE,
        })
        expect(
            resolveBookRoute({ ...read, books: [MAIN], slug: 'side', href, heldBook: SIDE })
        ).toEqual({ kind: 'missing' })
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

describe('holdLeavingBook', () => {
    const missing = { kind: 'missing' } as const
    it('keeps the book on screen while its delete is sent', () => {
        expect(
            holdLeavingBook(missing, { slug: 'main', lastBook: MAIN, leavingSlug: 'main' })
        ).toEqual({ kind: 'ready', book: MAIN })
    })
    it('shows a missing book that is not being left', () => {
        expect(
            holdLeavingBook(missing, { slug: 'main', lastBook: MAIN, leavingSlug: null })
        ).toEqual(missing)
        expect(
            holdLeavingBook(missing, { slug: 'main', lastBook: MAIN, leavingSlug: 'side' })
        ).toEqual(missing)
        expect(
            holdLeavingBook(missing, { slug: 'main', lastBook: undefined, leavingSlug: 'main' })
        ).toEqual(missing)
        expect(
            holdLeavingBook(missing, { slug: 'main', lastBook: SIDE, leavingSlug: 'main' })
        ).toEqual(missing)
    })
    it('leaves any other route alone', () => {
        const ready = { kind: 'ready', book: SIDE } as const
        expect(
            holdLeavingBook<typeof MAIN | typeof SIDE>(ready, {
                slug: 'main',
                lastBook: MAIN,
                leavingSlug: 'main',
            })
        ).toEqual(ready)
    })
})

describe('nextHeldBook', () => {
    const settled = { slug: 'main', isSettled: true, leavingSlug: null }
    it('takes the book a settled read lists', () => {
        expect(nextHeldBook(undefined, { ...settled, found: MAIN })).toBe(MAIN)
    })
    it('keeps the held book while the read is not settled', () => {
        const reload = { ...settled, isSettled: false, found: undefined }
        expect(nextHeldBook(MAIN, reload)).toBe(MAIN)
    })
    it('drops the held book when a settled read no longer lists it', () => {
        expect(nextHeldBook(MAIN, { ...settled, found: undefined })).toBeUndefined()
        // Dropped, a later reload holds nothing: the deleted book does not come back.
        const reload = { ...settled, isSettled: false, found: undefined }
        expect(nextHeldBook(undefined, reload)).toBeUndefined()
    })
    it('keeps the held book while its delete is sent', () => {
        const leaving = { ...settled, found: undefined, leavingSlug: 'main' }
        expect(nextHeldBook(MAIN, leaving)).toBe(MAIN)
        const other = { ...settled, found: undefined, leavingSlug: 'side' }
        expect(nextHeldBook(MAIN, other)).toBeUndefined()
    })
})

describe('deletedBookTarget', () => {
    const missing = { kind: 'missing' } as const
    const landing = { kind: 'ready', slug: 'side' } as const
    it('sends a book deleted on this device to the landing book', () => {
        expect(deletedBookTarget({ route: missing, isDeleted: true, landing })).toBe('side')
    })
    it('shows a missing book that was not deleted here', () => {
        expect(deletedBookTarget({ route: missing, isDeleted: false, landing })).toBeNull()
    })
    it('waits for the landing book, and has none when no book is left', () => {
        const loading = { kind: 'loading' } as const
        expect(deletedBookTarget({ route: missing, isDeleted: true, landing: loading })).toBeNull()
        const none = { kind: 'ready', slug: null } as const
        expect(deletedBookTarget({ route: missing, isDeleted: true, landing: none })).toBeNull()
    })
    it('leaves a book that resolves alone', () => {
        const ready = { kind: 'ready', book: MAIN } as const
        expect(deletedBookTarget({ route: ready, isDeleted: true, landing })).toBeNull()
    })
})

describe('scopedBookState', () => {
    const scope = {
        books,
        isError: false,
        hasHydrated: true,
        lastSlug: undefined,
        pick: 'current' as const,
    }
    it('gives the chosen book', () => {
        expect(scopedBookState({ ...scope, lastSlug: 'side' })).toEqual({
            kind: 'ready',
            book: SIDE,
        })
    })
    it('waits for the stored last book and for the books', () => {
        expect(scopedBookState({ ...scope, hasHydrated: false })).toEqual({ kind: 'waiting' })
        expect(scopedBookState({ ...scope, books: [] })).toEqual({ kind: 'waiting' })
    })
    it('is an error when the read failed and no book can be shown', () => {
        expect(scopedBookState({ ...scope, books: [], isError: true })).toEqual({ kind: 'error' })
        expect(scopedBookState({ ...scope, hasHydrated: false, isError: true })).toEqual({
            kind: 'error',
        })
    })
    it('keeps a book it can still show under a failed read', () => {
        expect(scopedBookState({ ...scope, isError: true })).toEqual({ kind: 'ready', book: MAIN })
    })
})
