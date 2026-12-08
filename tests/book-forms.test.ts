import { describe, expect, it } from 'vitest'
import { bookActions, bookFormSchema } from '~/tinycld/books/lib/book-forms'

describe('bookFormSchema', () => {
    const schema = bookFormSchema(new Set(['main']))
    const base = {
        name: 'Second',
        slug: 'second',
        default_level: 'none',
        copy_from: '',
        copy_kinds: [],
    }
    it('accepts a new book', () => expect(schema.safeParse(base).success).toBe(true))
    it.each([
        ['settings', 'Books uses this word'],
        ['main', 'Another book has this slug'],
        ['Second', 'lower-case'],
        ['', 'lower-case'],
    ])('refuses the slug %s', (slug, message) => {
        const r = schema.safeParse({ ...base, slug })
        expect(r.success).toBe(false)
        expect(JSON.stringify(r.error?.issues)).toContain(message)
    })
    it('refuses copy kinds with no source', () => {
        expect(schema.safeParse({ ...base, copy_kinds: ['accounts'] }).success).toBe(false)
    })
})

describe('bookActions', () => {
    it('gives a books admin every action but Delete on the last book', () => {
        expect(
            bookActions({ isBooksAdmin: true, isAdminOfBook: true, bookCount: 1 }).canDelete
        ).toBe(false)
        expect(
            bookActions({ isBooksAdmin: true, isAdminOfBook: true, bookCount: 2 }).canDelete
        ).toBe(true)
    })
    it('gives an admin of one book only its members', () => {
        expect(bookActions({ isBooksAdmin: false, isAdminOfBook: true, bookCount: 2 })).toEqual({
            canCreate: false,
            canRename: false,
            canArchive: false,
            canDelete: false,
            canManageMembers: true,
        })
    })
})
