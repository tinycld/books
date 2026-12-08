import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { RESERVED_BOOK_SLUGS } from '~/tinycld/books/lib/book-slug'

const screens = join(__dirname, '../tinycld/books/screens')

describe('Books routes', () => {
    it('keep every screen under [bookSlug]', () => {
        expect(readdirSync(screens).sort()).toEqual([
            '[...legacy].tsx',
            '[bookSlug]',
            '_layout.tsx',
            'index.tsx',
        ])
    })
    it('use no name a book slug could take', () => {
        const names = readdirSync(join(screens, '[bookSlug]'))
            .map(name => name.replace(/\.tsx$/, ''))
            .filter(name => !name.startsWith('_') && !name.startsWith('['))
        for (const name of names) expect(RESERVED_BOOK_SLUGS.has(name), name).toBe(true)
    })
})
