import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const help = path.resolve(__dirname, '../help')
const source = readFileSync(path.join(help, 'account-register.md'), 'utf8')
const chart = readFileSync(path.join(help, 'chart-of-accounts.md'), 'utf8')
const match = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(source)
const frontmatter = match?.[1] ?? ''
const body = match?.[2] ?? ''

describe('help/account-register.md', () => {
    it('has a title and a summary in its frontmatter', () => {
        expect(frontmatter).toMatch(/^title:\s*\S+/m)
        expect(frontmatter).toMatch(/^summary:\s*\S+/m)
    })

    it.each([
        'View register',
        'Opening balance',
        'Ending balance',
        'This month',
        'Own transactions only',
    ])('mentions "%s"', phrase => {
        expect(body).toContain(phrase)
    })

    it.each([
        'dated after',
        'Opening balance row',
        'last when',
        'Show this fiscal year',
        'when another range is selected',
        'No transactions yet',
        'Entries of the same day are in the order in which they were made, not in the order in which they were posted.',
    ])('explains "%s"', phrase => {
        expect(body).toContain(phrase)
    })

    it('is linked from the Chart of Accounts topic, which names both ways to open it', () => {
        expect(chart).toContain('help://books:account-register')
        expect(chart).toContain('View register button')
    })

    // The screen of a new entry does not exist yet
    it('names no control that the register does not have', () => {
        expect(body).not.toMatch(/New journal entry|Reconcile|New transfer/i)
    })

    it('says when the rows are cards beside an open entry', () => {
        expect(body).toContain('beside an open entry when the window is too narrow')
    })
})
