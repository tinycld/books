// Where the cells of a register are drawn: no cell over the next one, and the money inside the list
import type { login } from '@tinycld/core/e2e-helpers'

type Page = Parameters<typeof login>[0]

/**
 * The faults of each drawn line, read in one step. With `narrowTo`, the width of the list is changed first and put back
 * after, in the same step: no code of the app runs between, as in the first frame after a change of the window.
 */
export function layoutFaults(page: Page, narrowTo?: number) {
    return page.evaluate(width => {
        const shown = (testId: string) =>
            [...document.querySelectorAll<HTMLElement>(`[data-testid="${testId}"]`)].find(
                element => element.getBoundingClientRect().width > 0
            )
        const main = shown('register-main')
        const list = shown('register-list')
        if (!main || !list) return ['no list']
        if (width !== null) main.style.flex = `0 0 ${width}px`
        const inside = list.getBoundingClientRect()
        const lines = [
            ...list.querySelectorAll('[data-testid^="register-row-"]'),
            ...list.querySelectorAll('[data-testid^="register-card-"]'),
        ]
        // What of a cell can be seen: a parent that hides its overflow cuts it
        const seen = (cell: Element, line: Element) => {
            let { left, right, top, bottom } = cell.getBoundingClientRect()
            for (let at = cell.parentElement; at && at !== line; at = at.parentElement) {
                if (getComputedStyle(at).overflowX === 'visible') continue
                const box = at.getBoundingClientRect()
                left = Math.max(left, box.left)
                right = Math.min(right, box.right)
            }
            return { left, right, top, bottom }
        }
        const found: string[] = []
        for (const line of lines) {
            const cells = [...line.querySelectorAll('[data-testid^="register-cell-"]')].map(
                cell => ({
                    name: cell.getAttribute('data-testid')?.split('-')[2] ?? '',
                    ...seen(cell, line),
                })
            )
            const money = cells.filter(cell => ['debit', 'credit', 'balance'].includes(cell.name))
            if (!money.some(cell => cell.name === 'balance')) found.push('no balance')
            for (const cell of money) {
                if (cell.left < inside.left - 1 || cell.right > inside.right + 1) {
                    found.push(`${cell.name} outside`)
                }
            }
            for (const [at, one] of cells.entries()) {
                for (const other of cells.slice(at + 1)) {
                    const x = Math.min(one.right, other.right) - Math.max(one.left, other.left)
                    const y = Math.min(one.bottom, other.bottom) - Math.max(one.top, other.top)
                    if (x > 1 && y > 1) found.push(`${one.name} over ${other.name}`)
                }
            }
        }
        if (width !== null) main.style.flex = ''
        if (lines.length === 0) found.push('no line')
        return [...new Set(found)]
    }, narrowTo ?? null)
}
