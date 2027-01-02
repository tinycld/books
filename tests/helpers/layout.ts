// Where the cells of a list of rows or cards are drawn: no cell over the next one, and the money inside the list
import type { login } from '@tinycld/core/e2e-helpers'

type Page = Parameters<typeof login>[0]

interface ListIds {
    main: string
    list: string
    /** Starts of the test ids of a row and of a card */
    lines: string[]
    /** Start of the test id of a cell, whose next part is the name of the column */
    cell: string
    money: string[]
    /** The money cell that each line has */
    required: string
}

const REGISTER: ListIds = {
    main: 'register-main',
    list: 'register-list',
    lines: ['register-row-', 'register-card-'],
    cell: 'register-cell-',
    money: ['debit', 'credit', 'balance'],
    required: 'balance',
}

export const JOURNAL: ListIds = {
    main: 'entries-screen',
    list: 'entries-list',
    // The id of a record starts with 0, so the menu of a row does not count as a row
    lines: ['entries-row-0', 'entries-card-0'],
    cell: 'entries-cell-',
    money: ['total'],
    required: 'total',
}

/**
 * The faults of each drawn line, read in one step. With `narrowTo`, the width of the list is changed first and put back
 * after, in the same step: no code of the app runs between, as in the first frame after a change of the window.
 */
export function layoutFaults(page: Page, narrowTo?: number, ids: ListIds = REGISTER) {
    return page.evaluate(
        ({ width, ids }) => {
            const shown = (testId: string) =>
                [...document.querySelectorAll<HTMLElement>(`[data-testid="${testId}"]`)].find(
                    element => element.getBoundingClientRect().width > 0
                )
            const main = shown(ids.main)
            const list = shown(ids.list)
            if (!main || !list) return ['no list']
            if (width !== null) main.style.flex = `0 0 ${width}px`
            const inside = list.getBoundingClientRect()
            const lines = ids.lines.flatMap(start => [
                ...list.querySelectorAll(`[data-testid^="${start}"]`),
            ])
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
                const cells = [...line.querySelectorAll(`[data-testid^="${ids.cell}"]`)].map(
                    cell => ({
                        name: cell.getAttribute('data-testid')?.split('-')[2] ?? '',
                        ...seen(cell, line),
                    })
                )
                const money = cells.filter(cell => ids.money.includes(cell.name))
                if (!money.some(cell => cell.name === ids.required)) {
                    found.push(`no ${ids.required}`)
                }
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
        },
        { width: narrowTo ?? null, ids }
    )
}
