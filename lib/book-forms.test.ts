import { describe, expect, test } from 'vitest'
import { BLANK_BOOK, bookActions, bookFormSchema } from './book-forms'

const taken = new Set(['main'])
const check = (values: Partial<typeof BLANK_BOOK>) =>
    bookFormSchema(taken).safeParse({
        ...BLANK_BOOK,
        name: 'Sales',
        slug: 'sales-books',
        ...values,
    })
const messageOf = (values: Partial<typeof BLANK_BOOK>) => check(values).error?.issues[0]?.message

describe('the new book form', () => {
    test('takes a name and a usable slug', () => {
        expect(check({}).success).toBe(true)
    })

    test('says why a value is refused', () => {
        expect(messageOf({ name: '  ' })).toBe('Name the book.')
        expect(messageOf({ slug: 'A b' })).toBe(
            'Use lower-case letters, digits and dashes; start with a letter or digit.'
        )
        expect(messageOf({ slug: 'settings' })).toBe('Books uses this word. Choose another slug.')
        expect(messageOf({ slug: 'main' })).toBe('Another book has this slug.')
        expect(messageOf({ copyKinds: ['accounts'] })).toBe('Choose a book to copy from.')
    })
})

describe('the actions on a book', () => {
    test('a Books admin can do all, but not delete the last book', () => {
        const admin = { isBooksAdmin: true, isAdminOfBook: false }
        expect(bookActions({ ...admin, bookCount: 2 }).canDelete).toBe(true)
        expect(bookActions({ ...admin, bookCount: 1 }).canDelete).toBe(false)
    })

    test('an admin of one book manages its members only', () => {
        const actions = bookActions({ isBooksAdmin: false, isAdminOfBook: true, bookCount: 2 })
        expect(actions).toEqual({
            canCreate: false,
            canRename: false,
            canArchive: false,
            canDelete: false,
            canManageMembers: true,
        })
    })
})
