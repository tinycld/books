import { describe, expect, it } from 'vitest'
import { isUsableSlug, RESERVED_BOOK_SLUGS, slugFromName } from './book-slug'

describe('slugFromName', () => {
    it.each([
        ['Acme Widgets, Inc.', 'acme-widgets-inc'],
        ['  --  ', ''],
        ['Sales', 'sales-books'],
        ['Settings!', 'settings-books'],
        ['', ''],
        ['x'.repeat(40), 'x'.repeat(31)],
    ])('%s → %s', (name, slug) => expect(slugFromName(name)).toBe(slug))
})

describe('isUsableSlug', () => {
    it.each([
        ['acme', true],
        ['settings', false],
        ['Acme', false],
        ['-a', false],
        ['', false],
        ['x'.repeat(32), true],
        ['x'.repeat(33), false],
    ])('%s → %s', (slug, ok) => expect(isUsableSlug(slug)).toBe(ok))

    it('refuses each reserved name', () => {
        expect(RESERVED_BOOK_SLUGS.size).toBe(40)
        expect([...RESERVED_BOOK_SLUGS].filter(isUsableSlug)).toEqual([])
    })
})
