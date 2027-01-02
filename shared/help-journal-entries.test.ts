// The help topic of the journal: what it must say, and what it must not
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const help = path.resolve(__dirname, '../help')
const read = (name: string) => readFileSync(path.join(help, name), 'utf8')
const source = read('journal-entries.md')
const [, frontmatter = '', body = ''] = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(source) ?? []

/** The text of the section with this heading. */
const section = (heading: string) =>
    new RegExp(`\\n## ${heading}([\\s\\S]*?)(\\n## |$)`).exec(body)?.[1] ?? ''

describe('help/journal-entries.md', () => {
    it('has a title and a summary in its frontmatter', () => {
        expect(frontmatter).toMatch(/^title:\s*\S+/m)
        expect(frontmatter).toMatch(/^summary:\s*\S+/m)
    })

    it('links only to topics that exist', () => {
        const ids = [...source.matchAll(/help:\/\/books:([a-z0-9-]+)/g)].map(found => found[1])
        expect(ids).not.toEqual([])
        for (const id of ids) expect(existsSync(path.join(help, `${id}.md`)), id).toBe(true)
    })

    it.each([
        'create',
        'post',
        'draft',
        'Post & new',
        'edit',
        'reverse',
        'void',
        'auto-reverse',
    ])('mentions "%s"', phrase => {
        expect(body.toLowerCase()).toContain(phrase.toLowerCase())
    })

    it('says a void reversal entry can only be opened', () => {
        expect(body).toMatch(/void reversal[^\n]*\bopen/i)
    })

    it('states the close date rule for auto-reverse', () => {
        expect(section('Set an auto-reverse date')).toMatch(/close date/i)
    })

    it('mentions the admin override for the closed-period rule', () => {
        expect(section('Post an entry')).toMatch(/closed period/i)
        expect(section('Post an entry')).toMatch(/override/i)
    })

    it('says that a transfer cannot be reversed', () => {
        expect(section('Reverse an entry')).toMatch(/transfer[^\n]*cannot be reversed/i)
    })

    it('has no hand-written hostname, no Ctrl or Alt text, and names no other product', () => {
        expect(body.replace(/\{\{server-host\}\}/g, '')).not.toMatch(
            /\b[a-z0-9-]+(\.[a-z0-9-]+)*\.(com|org|net|io|dev|app)\b/i
        )
        expect(body).not.toMatch(/\b(Ctrl|Alt|quickbooks)\b/i)
    })

    it.each(['account-register.md', 'navigating-books.md'])('is linked from %s', name => {
        expect(read(name)).toContain('help://books:journal-entries')
    })

    describe('keyboard', () => {
        const keys = section('Keyboard shortcuts')

        it.each(['⌘↵', '⌘⇧↵', '⌘S', 'Esc', '⌘⌫'])('names the form key %s', key => {
            expect(keys).toContain(key)
        })

        it('names E for Edit, V for Void and R for Reverse', () => {
            expect(keys).toMatch(/\bE\b[^\n]*\bEdit\b/)
            expect(keys).toMatch(/\bV\b[^\n]*\bVoid\b/)
            expect(keys).toMatch(/\bR\b[^\n]*\bReverse\b/)
        })

        it('says the Date field has focus on a wide screen in a web browser', () => {
            const lines = body
                .split('\n')
                .filter(line => /date[^\n]*focus|focus[^\n]*date/i.test(line))
            expect(lines).not.toEqual([])
            for (const line of lines) {
                expect(line).toMatch(/wide screen/i)
                expect(line).toMatch(/web browser/i)
            }
        })

        it('says the form keys also work in a text box and E, V and R do not', () => {
            expect(keys).toMatch(/text box/i)
            expect(keys).not.toMatch(/click outside/i)
        })

        it('names the shortcut list key without the ⇧ glyph', () => {
            expect(keys).toMatch(/press \?/i)
            expect(body).not.toContain('⇧?')
        })
    })
})
