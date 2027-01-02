// A book of one test with its own entries, and the steps to its reports
import { randomUUID } from 'node:crypto'
import { expect, type login, newUserId, ownerOf, type TestServer } from '@tinycld/core/e2e-helpers'
import { bookToMake, createBook, openBooks, openSettingsSection, shown } from './book'
import { createAccount, fillAccount, panel, showChart, uniqueName } from './chart'
import { postElsewhere } from './elsewhere'
import { accountIdOf } from './register'

type Page = Parameters<typeof login>[0]

/** The day of the entries: each default range of a report has it. The browser and the server are in UTC. */
export const today = () => new Date().toISOString().slice(0, 10)

/**
 * From a page of Books, on a wide window: a new book with a bank account and an expense account, and one posted entry
 * of `amount` from the expense account into the bank.
 */
export async function makeBook(page: Page, server: TestServer, amount: number) {
    await openSettingsSection(page, 'books')
    const book = bookToMake('Reports')
    await createBook(page, book)
    await showChart(page)
    const bank = uniqueName('Bank')
    const expense = uniqueName('Expense')
    // A new book has no account, and an empty chart has no toolbar
    await page.getByRole('button', { name: 'New account', exact: true }).click()
    await fillAccount(page, { name: bank, type: 'Bank', detail: 'Checking' })
    await panel(page).getByRole('button', { name: 'Save', exact: true }).click()
    await expect(panel(page)).toHaveCount(0)
    await createAccount(page, { name: expense })
    const ids = {
        debit: await accountIdOf(page, bank),
        credit: await accountIdOf(page, expense),
    }
    const memo = uniqueName('Memo')
    const post = (more: number, note = uniqueName('Memo')) =>
        postElsewhere(server, { ...ids, amount: more, date: today(), memo: note })
    await post(amount, memo)
    return { ...book, bank, memo, post }
}

export async function startBook(page: Page, server: TestServer, amount: number) {
    await openBooks(page)
    return makeBook(page, server, amount)
}

/** A saved report of the owner over `source`. */
export async function seedReport(server: TestServer, title: string, source: string) {
    const auth = await ownerOf(server)
    const owner = auth.user?.id
    const row = { id: newUserId(), owner, title, spec: { version: 4, source, columns: [] } }
    // raw write: no screen makes a report of a source of another package when the workspace has none
    const response = await auth.fetch('/api/ferrobase/v1/records/write', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': randomUUID() },
        body: JSON.stringify({ ops: [{ op: 'insert', collection: 'core/reports', row }] }),
    })
    expect(response.status, await response.text()).toBe(200)
}

/** The list of the reports of the shown book, from the sidebar of a wide window. */
export async function openReportList(page: Page) {
    await shown(page, 'books-nav-reports').click()
    await expect(shown(page, 'books-reports')).toBeVisible()
}

export async function openReport(page: Page, title: string) {
    await shown(page, 'books-reports').getByText(title, { exact: true }).click()
    await expect(shown(page, 'report-title')).toHaveText(title)
}

/**
 * The elements that scroll sideways, by their test ids, and the page itself. Not the line of the chips of a report
 * (`report-controls`), which core's report view scrolls on purpose.
 */
export const sidewaysScrollers = (page: Page) =>
    page.evaluate(() => {
        const found = [...document.querySelectorAll<HTMLElement>('*')]
            .filter(element => {
                const { overflowX } = getComputedStyle(element)
                const scrolls = overflowX === 'auto' || overflowX === 'scroll'
                if (element.dataset.testid === 'report-controls') return false
                return scrolls && element.scrollWidth > element.clientWidth + 1
            })
            .map(element => element.dataset.testid ?? element.tagName)
        const root = document.documentElement
        if (root.scrollWidth > window.innerWidth) found.push('the page')
        return found
    })
