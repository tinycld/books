// What the specs of the register share. Their rows come from the seed environment `test-register`, and their dates are
// fixed, so each page gets the clock of that day before it loads the app
import { expect, type login } from '@tinycld/core/e2e-helpers'
import { REGISTER_TODAY } from '../../shared/seed-data/register'
import { accountRow, openSeededChart, rowAction, showChart } from './chart'

type Page = Parameters<typeof login>[0]

export const rows = (page: Page) => page.getByTestId(/^register-row-/).filter({ visible: true })
export const cards = (page: Page) => page.getByTestId(/^register-card-/).filter({ visible: true })
export const rowByMemo = (page: Page, memo: string) => rows(page).filter({ hasText: memo })
export const cardByMemo = (page: Page, memo: string) => cards(page).filter({ hasText: memo })
export const drawer = (page: Page) => page.getByTestId('register-entry-drawer')
export const title = (page: Page) => page.getByTestId('register-title').filter({ visible: true })
export const field = (page: Page, id: string) => page.getByTestId(`register-drawer-field-${id}`)
export const drawerLines = (page: Page) => page.getByTestId(/^register-drawer-line-/)

/** The class of the chosen row. `hover:bg-accent` is not it. */
export const SELECTED = /(^|\s)bg-accent(\s|$)/

export async function openRegisterChart(page: Page) {
    await page.clock.setFixedTime(new Date(REGISTER_TODAY))
    await openSeededChart(page)
}

/** From the register or the chart, on a wide window. */
export async function openRegister(page: Page, name: string) {
    await showChart(page)
    await rowAction(page, name, 'View register')
    await expect(title(page)).toContainText(name)
}

export async function startRegister(page: Page, name: string) {
    await openRegisterChart(page)
    await openRegister(page, name)
}

export async function chooseRange(page: Page, label: string) {
    await page.getByTestId('register-range').click()
    await page.getByRole('menuitem', { name: label, exact: true }).click()
    await expect(page.getByTestId('register-range')).toContainText(label)
}

export const accountIdOf = async (page: Page, name: string) => {
    const testId = await accountRow(page, name).first().getAttribute('data-testid')
    return String(testId).replace(/^account-(row|card)-/, '')
}

/** The cell of the row that has this memo. */
export async function cellOf(page: Page, memo: string, column: string) {
    const testId = await rowByMemo(page, memo).getAttribute('data-testid')
    return page.getByTestId(
        `register-cell-${column}-${String(testId).replace('register-row-', '')}`
    )
}

const cents = (text: string) => {
    const match = text.match(/\$([\d,]+)\.(\d{2})/)
    if (!match) return 0
    const value = Number(`${match[1]?.replace(/,/g, '')}${match[2]}`)
    return /^\s*[-−(]/.test(text) ? -value : value
}

/** Each drawn row, in the order of the screen: its money in cents. One read, so no row moves between two reads. */
export async function readRows(page: Page) {
    const texts = await rows(page).evaluateAll(elements =>
        elements
            .map(element => {
                const id = (element.getAttribute('data-testid') ?? '').replace('register-row-', '')
                const text = (column: string) =>
                    element.querySelector(`[data-testid="register-cell-${column}-${id}"]`)
                        ?.textContent ?? ''
                return {
                    id,
                    y: element.getBoundingClientRect().y,
                    date: text('date'),
                    debit: text('debit'),
                    credit: text('credit'),
                    balance: text('balance'),
                }
            })
            .sort((a, b) => a.y - b.y)
    )
    return texts.map(row => ({
        id: row.id,
        day: Date.parse(row.date),
        debit: cents(row.debit),
        credit: cents(row.credit),
        balance: cents(row.balance),
    }))
}

export const moneyCents = cents

/** Each balance differs from the one of the row before it in time by the money of the row. */
export function expectRunningBalance(
    found: Awaited<ReturnType<typeof readRows>>,
    order: 'newest' | 'oldest'
) {
    expect(found.length).toBeGreaterThan(1)
    const inTime = order === 'newest' ? [...found].reverse() : found
    for (const [at, row] of inTime.entries()) {
        const before = inTime[at - 1]
        if (before) expect(row.balance - before.balance).toBe(row.debit - row.credit)
    }
}
