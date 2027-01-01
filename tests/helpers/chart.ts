import { expect, type login } from '@tinycld/core/e2e-helpers'
import { bookToMake, openBooks, SECOND_BOOK, shown, switchToBook } from './book'

type Page = Parameters<typeof login>[0]

/** The chart of the shown book, from the sidebar of a wide window. */
export async function showChart(page: Page) {
    await shown(page, 'books-nav-accounts').click()
    await expect(page.getByRole('heading', { name: 'Chart of Accounts' })).toBeVisible()
}

/** The chart of the second seeded book, which has accounts and posted entries. */
export async function openSeededChart(page: Page) {
    await openBooks(page)
    await switchToBook(page, SECOND_BOOK.slug)
    await showChart(page)
    await expect(accountRow(page, 'Business Checking')).toBeVisible()
}

/** A row of the table, or a card: beside an open panel the list can be too narrow for the table. */
export const accountRow = (page: Page, name: string) =>
    page.getByTestId(/^account-(row|card)-/).filter({ hasText: name, visible: true })

export const panel = (page: Page) => page.getByTestId('account-panel')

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
