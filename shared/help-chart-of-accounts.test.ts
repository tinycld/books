import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const help = path.resolve(__dirname, '../help')
const source = readFileSync(path.join(help, 'chart-of-accounts.md'), 'utf8')
const match = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(source)
const frontmatter = match?.[1] ?? ''
const body = match?.[2] ?? ''

const section = (title: string) =>
    new RegExp(`^## ${title}\\s*$([\\s\\S]*?)(?=^## |(?![\\s\\S]))`, 'm').exec(body)?.[1] ?? ''

describe('help/chart-of-accounts.md', () => {
    it('has a title and a summary in its frontmatter', () => {
        expect(frontmatter).toMatch(/^title:\s*\S+/m)
        expect(frontmatter).toMatch(/^summary:\s*\S+/m)
    })

    it('names the button, the failed row and the shape of the file', () => {
        expect(body).toContain('Import N accounts')
        expect(body).toContain('Row N')
        expect(body).toContain('comma-separated')
        expect(body).toContain('group chips')
    })

    it('says which row of two with the same number is not imported', () => {
        expect(body).toMatch(/same number[\s\S]*parents[\s\S]*not imported/i)
        expect(body).toMatch(/inserted second/i)
    })

    it('says every row needs a type and a detail type that belong together', () => {
        const text = section('Import accounts from a CSV file')
        expect(text).toMatch(/detail type that belong together[\s\S]*example/i)
    })

    it('says that a refused row saves no row of its group', () => {
        expect(body).toContain('no row of its group is saved')
    })

    it('lists the keys of the chart, the panel and the import', () => {
        const text = section('Keys')
        for (const key of ['N', 'I', '⌘Enter', '⌘⇧Enter', 'Escape', 'O', 'C', 'B']) {
            expect(text).toContain(`| ${key} |`)
        }
    })

    it('names the two reasons that block a delete', () => {
        const text = section('Delete an account')
        expect(text).toMatch(/journal lines/)
        expect(text).toMatch(/sub-accounts/)
    })

    // The screens of these words do not exist yet
    it('names no screen that the package does not have', () => {
        expect(body).not.toMatch(/Banking|tax agency|Lists page|Opening balances/i)
    })

    it('says how to open the register of an account, and links its help', () => {
        expect(body).toContain('View register')
        expect(body).toContain('help://books:account-register')
        expect(existsSync(path.join(help, 'account-register.md'))).toBe(true)
    })

    it('shows only images that are there', () => {
        const images = [...body.matchAll(/\]\((images\/[^)]+)\)/g)].map(found => found[1])
        expect(images.length).toBeGreaterThan(0)
        for (const image of images) expect(existsSync(path.join(help, image))).toBe(true)
    })

    it('writes no shortcut of another system and no host name', () => {
        expect(body).not.toMatch(/\b(Ctrl|Control|Cmd|Command|Alt|Option|Shift)\s*\+/i)
        expect(body).not.toMatch(/\b[a-z0-9-]+\.(com|org|net|io|dev|app|co)\b/i)
    })
})
