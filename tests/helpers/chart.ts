import { expect, type login } from '@tinycld/core/e2e-helpers'
import { bookToMake, openBooks, SECOND_BOOK, shown, switchToBook } from './book'

type Page = Parameters<typeof login>[0]

/** The chart of the shown book, from the sidebar of a wide window. */
export async function showChart(page: Page) {
    await shown(page, 'books-nav-accounts').click()
    await expect(page.getByRole('heading', { name: 'Chart of Accounts' })).toBeVisible()
}

/** The chart of the second seeded book, which has accounts and posted entries. */
export async function openSeededChart(page: Page, { expectRows = true } = {}) {
    await openBooks(page)
    await switchToBook(page, SECOND_BOOK.slug)
    await showChart(page)
    if (expectRows) await expect(accountRow(page, 'Business Checking')).toBeVisible()
}

/**
 * Refuses each load of the accounts until `allow`, in place of the server, which has no rule that refuses the owner.
 * Call it before the page loads the app.
 */
export async function refuseAccountLoads(page: Page) {
    let isRefused = true
    await page.routeWebSocket('**/ws', socket => {
        const server = socket.connectToServer()
        socket.onMessage(message => {
            const { t, id, collection } = JSON.parse(String(message))
            if (!isRefused || t !== 'sub' || collection !== 'books/accounts') {
                server.send(message)
                return
            }
            socket.send(JSON.stringify({ t: 'error', id, code: 'forbidden', message: 'no' }))
        })
    })
    return {
        allow: () => {
            isRefused = false
        },
    }
}

/** A row of the table, or a card: a phone has cards. */
export const accountRow = (page: Page, name: string) =>
    page.getByTestId(/^account-(row|card)-/).filter({ hasText: name, visible: true })

export const panel = (page: Page) => page.getByTestId('account-panel')

export const HEADER = 'Number,Name,Type,Detail type,Parent,Description,Inactive'
export const utilities = (name: string, parent = '') => `,${name},Expense,Utilities,${parent},,`

export async function chooseFile(page: Page, text: string, name = 'accounts.csv') {
    const chooser = page.waitForEvent('filechooser')
    await page.getByRole('button', { name: 'Choose file' }).click()
    await (await chooser).setFiles({ name, mimeType: 'text/csv', buffer: Buffer.from(text) })
}

/** From the chart, with accounts or with none. */
export async function openImport(page: Page) {
    await page
        .getByTestId('account-import-link')
        .or(page.getByTestId('account-empty-import'))
        .click()
    await expect(page.getByRole('button', { name: 'Choose file' })).toBeVisible()
}

/** A name that no other test has: the tests of a worker share its database. */
export const uniqueName = (kind: string) => bookToMake(kind).name

export async function choose(page: Page, field: 'type' | 'detail-type' | 'parent', label: string) {
    await panel(page).getByTestId(`account-${field}`).click()
    await page.getByRole('menuitem', { name: label, exact: true }).click()
}

interface NewAccount {
    name: string
    type?: string
    detail?: string
    parent?: string
    number?: string
}

/** Fills the open panel of a new account. */
export async function fillAccount(page: Page, account: NewAccount) {
    const { name, type = 'Expense', detail = 'Utilities', parent, number } = account
    await panel(page).getByLabel('Account name').fill(name)
    if (number) await panel(page).getByLabel('Account number').fill(number)
    await choose(page, 'type', type)
    await choose(page, 'detail-type', detail)
    if (parent) await choose(page, 'parent', parent)
}

export async function createAccount(page: Page, account: NewAccount) {
    await page.getByTestId('account-new-toolbar').click()
    await fillAccount(page, account)
    await panel(page).getByRole('button', { name: 'Save', exact: true }).click()
    await expect(panel(page)).toHaveCount(0)
    await expect(accountRow(page, account.name)).toBeVisible()
}

export async function rowAction(page: Page, name: string, action: string) {
    await accountRow(page, name)
        .getByRole('button', { name: `Actions for ${name}` })
        .click()
    await page.getByRole('menuitem', { name: action, exact: true }).click()
}
