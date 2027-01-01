import { describe, expect, test } from 'vitest'
import { isUsableSlug } from '../book-slug'
import { brokenLimit } from '../field-limits'
import { MAIN_BOOK, SECOND_BOOK, SEED_BOOKS } from './books'

// No row of the books has a date, so there is nothing to test for each day of the year
describe('the seeded books', () => {
    test('the first book of the installation keeps its slug', () => {
        expect(MAIN_BOOK.slug).toBe('main')
    })

    test('each book has a usable slug of its own', () => {
        const slugs = SEED_BOOKS.map(book => book.slug)
        expect(slugs.every(isUsableSlug)).toBe(true)
        expect(new Set(slugs).size).toBe(slugs.length)
    })

    test('each book and its settings are within the limits of the server', () => {
        for (const { name, settings } of SEED_BOOKS) {
            expect(brokenLimit('books', { name })).toBeNull()
            expect(brokenLimit('settings', settings)).toBeNull()
        }
    })

    test('a member with no role reads the first book and not the second', () => {
        expect(MAIN_BOOK.default_level).toBe('bookkeeper')
        expect(SECOND_BOOK.default_level).toBe('none')
    })
})
