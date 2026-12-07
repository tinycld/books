import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { isUsableSlug, RESERVED_BOOK_SLUGS, slugFromName } from '~/tinycld/books/lib/book-slug'

const root = join(__dirname, '..')

function stringList(text: string): string[] {
    return [...text.matchAll(/['"]([a-z0-9-]+)['"]/g)].map(m => m[1])
}

describe('RESERVED_BOOK_SLUGS', () => {
    it('is the server list', () => {
        const go = readFileSync(join(root, 'server/book_lifecycle.go'), 'utf8')
        const block =
            /var reservedBookSlugs = map\[string\]bool\{([\s\S]*?)\n\}/.exec(go)?.[1] ?? ''
        const server = [...block.matchAll(/"([a-z0-9-]+)": true/g)].map(m => m[1])
        expect([...RESERVED_BOOK_SLUGS].sort()).toEqual(server.sort())
    })
    it('is the list migration 2100000053 checks', () => {
        const js = readFileSync(
            join(root, 'pb-migrations/2100000053_create_books_books.js'),
            'utf8'
        )
        const list = /const RESERVED = \[([\s\S]*?)\]/.exec(js)?.[1] ?? ''
        expect(stringList(list).sort()).toEqual([...RESERVED_BOOK_SLUGS].sort())
    })
})

describe('slugFromName', () => {
    it.each([
        ['Acme Widgets, Inc.', 'acme-widgets-inc'],
        ['  --  ', ''],
        ['Sales', 'sales-books'],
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
    ])('%s → %s', (slug, ok) => expect(isUsableSlug(slug)).toBe(ok))
})
