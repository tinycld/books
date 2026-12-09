import { describe, expect, it } from 'vitest'
import { accessFromRow, capForArchived } from '../tinycld/books/lib/access'

describe('accessFromRow', () => {
    it('denies everything until the row has loaded', () => {
        expect(accessFromRow({ level: 'admin' }, false)).toEqual({
            level: 'none',
            canRead: false,
            canWrite: false,
            isAdmin: false,
            isReady: false,
        })
    })

    it.each([
        ['none', false, false, false],
        ['read_only', true, false, false],
        ['bookkeeper', true, true, false],
        ['admin', true, true, true],
    ])('maps %s', (level, canRead, canWrite, isAdmin) => {
        expect(accessFromRow({ level }, true)).toEqual({
            level,
            canRead,
            canWrite,
            isAdmin,
            isReady: true,
        })
    })

    it('treats a missing or unknown level as none', () => {
        expect(accessFromRow(undefined, true).level).toBe('none')
        expect(accessFromRow({ level: 'owner' }, true).level).toBe('none')
    })
})

// The server's books_access view caps the level of an archived book; the client applies the
// same cap at once. The book admin flag is not a field of the level, so it stays (P16).
describe('capForArchived', () => {
    const bookkeeper = accessFromRow({ level: 'bookkeeper' }, true)
    const admin = accessFromRow({ level: 'admin' }, true)

    it('makes a writer read-only in an archived book', () => {
        expect(capForArchived(bookkeeper, true)).toEqual({
            level: 'read_only',
            canRead: true,
            canWrite: false,
            isAdmin: false,
            isReady: true,
        })
    })

    it('changes nothing in an open book', () => {
        expect(capForArchived(bookkeeper, false)).toBe(bookkeeper)
        expect(capForArchived(admin, false)).toBe(admin)
    })

    it('changes nothing for a level at or below read-only', () => {
        const reader = accessFromRow({ level: 'read_only' }, true)
        const none = accessFromRow({ level: 'none' }, true)
        expect(capForArchived(reader, true)).toBe(reader)
        expect(capForArchived(none, true)).toBe(none)
    })

    it('takes admin and writes from an admin, and keeps the book admin flags (P16)', () => {
        const withFlags = { ...admin, isBookAdmin: true, isBooksAdmin: true }
        expect(capForArchived(withFlags, true)).toEqual({
            ...withFlags,
            level: 'read_only',
            canWrite: false,
            isAdmin: false,
        })
    })
})
