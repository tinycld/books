import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const source = readFileSync(path.resolve(__dirname, '../help/books-and-companies.md'), 'utf8')
const match = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(source)
const frontmatter = match?.[1] ?? ''
const body = match?.[2] ?? ''

describe('help/books-and-companies.md', () => {
    it('has a title and a summary in its frontmatter', () => {
        expect(frontmatter).toMatch(/^title:\s*\S+/m)
        expect(frontmatter).toMatch(/^summary:\s*\S+/m)
    })
    it.each([
        '## Switch between books',
        '## Create a book',
        '## Choose who can open a book',
        '## Rename, archive or delete a book',
    ])('has the section %s', heading => {
        expect(body).toContain(heading)
    })
    it('says customers and vendors are never copied', () => {
        expect(body).toContain('Customers and vendors are never copied.')
    })
})
