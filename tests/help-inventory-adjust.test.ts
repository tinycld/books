import { existsSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { ADJUSTMENT_CHROME } from '../tinycld/books/lib/adjustment-kind'
import { LOW_STOCK_TEXTS, STOCK_STATUS_TITLE } from '../tinycld/books/lib/inventory-reports-fixture'
import { letterKey, lineWith, readHelpTopic, sectionOf } from './help-topic'

// The help of inventory-adjust (spec §3.12): the two new topics, books:inventory-adjustments
// and books:bin-locations, and the topics it updates. Each case fails when a topic does not
// name the new report, form or screen part.
const helpDir = path.resolve(__dirname, '../help')

// The titles tests/e2e/help-screenshots.spec.ts searches the help for.
const NEW_TOPICS = [
    ['inventory-adjustments', 'Inventory adjustments'],
    ['bin-locations', 'Bin locations'],
] as const

describe.each(NEW_TOPICS)('help/%s.md', (id, title) => {
    const { exists, source, frontmatter, body } = readHelpTopic(id)

    it('exists, with a title, a summary, tags and an order in its frontmatter', () => {
        expect(exists).toBe(true)
        expect(frontmatter).toMatch(new RegExp(`^title:\\s*${title}\\s*$`, 'm'))
        expect(frontmatter).toMatch(/^summary:\s*\S+/m)
        expect(frontmatter).toMatch(/^tags:\s*\S+/m)
        expect(frontmatter).toMatch(/^order:\s*\d+/m)
    })

    it('starts with the task', () => {
        expect(body.trimStart()).toMatch(/^To /)
    })

    it('links only to topics that exist', () => {
        const ids = [...source.matchAll(/help:\/\/books:([a-z0-9-]+)/g)].map(m => m[1])
        expect(ids.length).toBeGreaterThan(0)
        for (const linked of ids) {
            expect(existsSync(path.join(helpDir, `${linked}.md`)), `help://books:${linked}`).toBe(
                true
            )
        }
    })

    it('hand-writes no hostname and no Ctrl, Shift or Alt key text', () => {
        expect(exists).toBe(true)
        const stripped = body.replaceAll('{{server-host}}', '')
        expect(stripped).not.toMatch(/\b[a-z0-9-]+(\.[a-z0-9-]+)*\.(com|org|net|io|dev|app|co)\b/i)
        expect(body).not.toMatch(/\b(Ctrl|Control|Cmd|Command|Shift|Alt|Option)\s*\+/i)
    })
})

describe('help/inventory-adjustments.md', () => {
    const { body } = readHelpTopic('inventory-adjustments')

    it('is the help topic of the adjustment screen', () => {
        expect(ADJUSTMENT_CHROME.helpTopic).toBe('books:inventory-adjustments')
    })

    it('names the form', () => {
        expect(body).toContain('New inventory adjustment')
    })

    it('covers each task of the spec', () => {
        for (const subject of [
            /add stock at a cost|at a cost/i,
            /revalu/i,
            /\bcount\b/i,
            /\bPost\b/,
            /\bcorrect/i,
            /\bVoid\b/,
            /journal entry|Books posts/i,
        ]) {
            expect(body).toMatch(subject)
        }
    })

    // Spec §3.2 Keys: group "Inventory adjustment" and group "Lines", and the read view.
    it.each([
        ['Post & new', /⌘⇧↵|⇧⌘↵/],
        ['Post', /⌘↵/],
        ['Save draft', /⌘S/],
        ['Delete draft', /⌘⌫/],
        ['Add line', /⌥↵/],
    ])('lists the key of %s in Mac glyphs', (action, key) => {
        expect(lineWith(body, new RegExp(action.replace('&', '(&|and)')), key)).toBeDefined()
    })

    it.each([
        ['Edit', 'E'],
        ['Void', 'V'],
        ['Copy', 'C'],
    ])('lists the read view key of %s', (action, letter) => {
        expect(lineWith(body, new RegExp(`\\b${action}\\b`), letterKey(letter))).toBeDefined()
    })
})

describe('help/bin-locations.md', () => {
    const { body } = readHelpTopic('bin-locations')

    it('covers each task of the spec', () => {
        for (const subject of [
            /default bin/i,
            /\bsale\b/i,
            /\bbill\b/i,
            /\badjust/i,
            /\bmove\b/i,
            /No bin/,
        ]) {
            expect(body).toMatch(subject)
        }
    })

    // Inventory-reports spec §3.4: one sentence names Stock Status and its Count sheet,
    // which the tab's button and a row's menu open; the old report is gone.
    it('names the Stock Status report and its Count sheet in one sentence', () => {
        expect(STOCK_STATUS_TITLE).toBe('Stock Status')
        const sentences = body.split(/(?<=[.!?])\s+/)
        expect(
            sentences.some(
                sentence =>
                    sentence.includes(STOCK_STATUS_TITLE) && /\bCount sheet\b/.test(sentence)
            ),
            'a sentence that names Stock Status and Count sheet'
        ).toBe(true)
    })

    it('has no Stock by Bin Location', () => {
        expect(body).not.toContain('Stock by Bin Location')
        expect(body).not.toContain('Stock in this bin')
        expect(body).not.toMatch(/\bStock by bin\b/)
    })
})

describe('the topics inventory-adjust updates', () => {
    it('inventory names low stock and the reorder point, and links the two new topics', () => {
        const { body } = readHelpTopic('inventory')
        expect(body).toMatch(/\blow\b/i)
        expect(lineWith(body, /\blow\b/i, /reorder point/i)).toBeDefined()
        expect(body).toContain('(help://books:inventory-adjustments)')
        expect(body).toContain('(help://books:bin-locations)')
    })

    it('products-services names the Low stock chip and the stock line', () => {
        const { body } = readHelpTopic('products-services')
        expect(body).toContain('Low stock')
        expect(body).toMatch(/on hand/)
    })

    // Inventory-reports spec §3.7: "On purchase order" and "Low stock" of the inventory topic
    // name Stock Status, and "Low stock" names the dashboard widget.
    it('inventory names Stock Status under "On purchase order" and "Low stock", and the widget', () => {
        const { body } = readHelpTopic('inventory')
        const onOrder = sectionOf(body, 'On purchase order')
        const low = sectionOf(body, 'Low stock')
        expect(onOrder).toContain(STOCK_STATUS_TITLE)
        expect(low).toContain(STOCK_STATUS_TITLE)
        expect(low).toMatch(/\bwidget\b/i)
        expect(low).toMatch(/\bDashboard\b/i)
    })

    // Inventory-reports spec §3.7: the dashboard topic names the Low stock widget.
    it('dashboard names the Low stock widget and what it lists', () => {
        const { body } = readHelpTopic('dashboard')
        expect(lineWith(body, new RegExp(`\\*\\*${LOW_STOCK_TEXTS.title}\\*\\*`))).toBeDefined()
        expect(lineWith(body, /\bLow stock\b/, /reorder point/i)).toBeDefined()
    })

    // Inventory-reports spec §2, §3.7: the Reports menu of the list opens Stock Status too.
    it('products-services names Stock Status with the Reports menu', () => {
        const { body } = readHelpTopic('products-services')
        expect(lineWith(body, /\bReports menu\b/, new RegExp(STOCK_STATUS_TITLE))).toBeDefined()
    })

    // Inventory-reports spec §3.4: one sentence of the reports topic names Stock Status.
    it('reports names the Stock Status in a sentence', () => {
        const { body } = readHelpTopic('reports')
        expect(lineWith(body, new RegExp(`\\b${STOCK_STATUS_TITLE}\\b`))).toBeDefined()
    })
})
