import { describe, expect, it } from 'vitest'
import {
    LOW_STOCK_TEXTS,
    STOCK_STATUS_TITLE,
    VALUATION_DETAIL_TITLE,
    VALUATION_SUMMARY_TITLE,
} from '../tinycld/books/lib/inventory-reports-fixture'
import { readHelpTopic } from './help-topic'

// Inventory-reports spec §3.7: the new topic books:inventory-reports.
describe('help/inventory-reports.md', () => {
    const { exists, frontmatter, body } = readHelpTopic('inventory-reports')
    const sentences = body.split(/(?<=[.!?])\s+/)
    const oneSentence = (...phrases: RegExp[]) =>
        sentences.some(sentence => phrases.every(phrase => phrase.test(sentence)))

    // tests/e2e/help-screenshots.spec.ts searches the help for this title.
    it('exists, with its title, a summary and order 36 in its frontmatter', () => {
        expect(exists).toBe(true)
        expect(frontmatter).toMatch(/^title:\s*Inventory reports\s*$/m)
        expect(frontmatter).toMatch(/^summary:\s*\S+/m)
        expect(frontmatter).toMatch(/^order:\s*36\s*$/m)
    })

    it('has the six tags', () => {
        const tags = (/^tags:\s*\[(.*)\]\s*$/m.exec(frontmatter)?.[1] ?? '')
            .split(',')
            .map(tag => tag.trim().replace(/^["']|["']$/g, ''))
        expect(tags).toEqual(
            expect.arrayContaining([
                'inventory',
                'valuation',
                'stock status',
                'low stock',
                'reorder point',
                'report',
            ])
        )
    })

    it('starts with the task', () => {
        expect(body.trimStart()).toMatch(/^To /)
    })

    it('shows its screenshot', () => {
        expect(body).toMatch(/!\[[^\]]+\]\(images\/inventory-reports-1\.png\)/)
    })

    it.each([
        VALUATION_SUMMARY_TITLE,
        VALUATION_DETAIL_TITLE,
        STOCK_STATUS_TITLE,
    ])('names the report "%s"', title => {
        expect(body).toContain(title)
    })

    it('names the Count sheet view and the Counted column', () => {
        expect(body).toMatch(/\bCount sheet\b/)
        expect(body).toMatch(/\bCounted\b/)
    })

    it('says the bins are in number order, "A-2" before "A-10", in one sentence', () => {
        expect(oneSentence(/A-2/, /A-10/)).toBe(true)
        expect(body.indexOf('A-2')).toBeLessThan(body.indexOf('A-10'))
    })

    it('names the Low stock widget', () => {
        expect(oneSentence(new RegExp(`\\b${LOW_STOCK_TEXTS.title}\\b`), /\bwidget\b/i)).toBe(true)
    })

    it('links the Books reports topic', () => {
        expect(body).toContain('(help://books:reports)')
    })

    it('hand-writes no hostname and no Ctrl', () => {
        expect(exists).toBe(true)
        const stripped = body.replaceAll('{{server-host}}', '')
        expect(stripped).not.toMatch(/\b[a-z0-9-]+(\.[a-z0-9-]+)*\.(com|org|net|io|dev|app|co)\b/i)
        expect(stripped).not.toMatch(/\blocalhost\b/)
        expect(body).not.toMatch(/\bCtrl\b/)
    })
})
