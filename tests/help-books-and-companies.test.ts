import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { sectionOf } from './help-topic'

const source = readFileSync(path.resolve(__dirname, '../help/books-and-companies.md'), 'utf8')
const match = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(source)
const frontmatter = match?.[1] ?? ''
const body = match?.[2] ?? ''

const helpDir = path.resolve(__dirname, '../help')
const topics = readdirSync(helpDir).filter(name => name.endsWith('.md'))
const topicIds = new Set(topics.map(name => name.replace(/\.md$/, '')))

describe('help topics after books per company', () => {
    it.each(topics)('%s has no stale hub text and links only to real topics', name => {
        const text = readFileSync(path.join(helpDir, name), 'utf8')
        expect(text).not.toContain('Show all reports')
        expect(text).not.toContain('Showing reports from Books')
        expect(text).not.toMatch(/(?<!not )in the Reports hub/)
        for (const link of text.matchAll(/help:\/\/books:([a-z0-9-]+)/g)) {
            expect(topicIds.has(link[1])).toBe(true)
        }
    })
})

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
    it.each([
        '## Archived books',
        '## Delete the book you are in',
        '## Books in Settings',
        '## Search across books',
        '## From the command line',
    ])('has the section %s', heading => expect(body).toContain(heading))
    it('links the command-line help', () => {
        expect(sectionOf(body, 'From the command line')).toContain('help://books:command-line')
    })
    it('names the copied records that block a delete', () => {
        const text = sectionOf(body, 'Rename, archive or delete a book')
        for (const word of ['products', 'tax rates', 'tax agencies', 'bins', 'attachments']) {
            expect(text).toContain(word)
        }
    })
    it('keeps the archive facts in one section', () => {
        expect(sectionOf(body, 'Archived books')).toContain('Access and the member roles')
        expect(body.match(/keeps Access/g)).toBeNull()
    })
    it('says customers and vendors are never copied', () => {
        expect(body).toContain('Customers and vendors are never copied.')
    })
})
