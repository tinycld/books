// What the chart does when something goes wrong, and with its keys. A refusal or a lost answer that no user can cause
// from the screen comes from the socket of the page
import { expect, holdWrites, type login, test } from '@tinycld/core/e2e-helpers'
import {
    accountRow,
    createAccount,
    fillAccount,
    openSeededChart,
    panel,
    refuseAccountLoads,
    rowAction,
    uniqueName,
} from './helpers/chart'

type Page = Parameters<typeof login>[0]

const isFocused = (name: string, page: Page) => expect(accountRow(page, name)).toBeFocused()

test('the table stays beside the panel, and the row has the focus after the close', async ({
    page,
}) => {
    await openSeededChart(page)
    const row = accountRow(page, 'Business Checking')
    await row.focus()
    await page.keyboard.press('Enter')
    await expect(panel(page)).toBeVisible()
    await expect(page.getByTestId('account-table')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(panel(page)).toHaveCount(0)
    await isFocused('Business Checking', page)
    await page.keyboard.press(' ')
    await panel(page).getByRole('button', { name: 'Close panel' }).click()
    await expect(panel(page)).toHaveCount(0)
    await isFocused('Business Checking', page)
})

test('a checkbox and a caret do not open the row', async ({ page }) => {
    await openSeededChart(page)
    await page.getByRole('checkbox', { name: 'Select Business Checking' }).click()
    await expect(page.getByRole('checkbox', { name: 'Select Business Checking' })).toBeChecked()
    await page.getByRole('button', { name: 'Collapse Software Subscriptions' }).click()
    await expect(accountRow(page, 'Design Tools')).toHaveCount(0)
    await expect(panel(page)).toHaveCount(0)
})

test('a filter with no match offers no new account and no import', async ({ page }) => {
    await openSeededChart(page)
    await page.getByTestId('account-search').fill('no such account')
    const empty = page.getByTestId('accounts-empty')
    await expect(empty).toContainText('No accounts match')
    await expect(empty.getByRole('button', { name: 'Clear filters' })).toBeVisible()
    await expect(empty.getByRole('button', { name: 'New account' })).toHaveCount(0)
    await expect(page.getByTestId('account-empty-import')).toHaveCount(0)
})

test('the keys make an account, save it, and open the import', async ({ page }) => {
    await openSeededChart(page)
    await page.keyboard.press('n')
    await expect(panel(page).getByLabel('Account name')).toBeFocused()
    const first = uniqueName('Key')
    await fillAccount(page, { name: first })
    await page.keyboard.press('ControlOrMeta+Shift+Enter')
    await expect(accountRow(page, first)).toBeVisible()
    await expect(panel(page).getByLabel('Account name')).toHaveValue('')
    await expect(panel(page).getByLabel('Account name')).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(panel(page)).toHaveCount(0)
    await page.keyboard.press('i')
    await expect(page.getByRole('button', { name: 'Choose file' })).toBeVisible()
})

test('a refused delete says why in its dialog', async ({ page }) => {
    const writes = await holdWrites(page)
    await openSeededChart(page)
    const name = uniqueName('Kept')
    await createAccount(page, { name })
    await rowAction(page, name, 'Delete')
    const dialog = page.getByRole('dialog')
    writes.start()
    await dialog.getByRole('button', { name: 'Delete', exact: true }).click()
    await writes.refuse({ code: 'rejected', reason: 'refused', message: 'This one stays.' })
    await expect(dialog).toContainText('This one stays.')
    await expect(accountRow(page, name)).toHaveCount(1)
    writes.stop()
    await dialog.getByRole('button', { name: 'Delete', exact: true }).click()
    await expect(dialog).toHaveCount(0)
    await expect(accountRow(page, name)).toHaveCount(0)
})

test('the delete dialog does not show an error of another change', async ({ page }) => {
    await openSeededChart(page)
    await rowAction(page, 'Software Subscriptions', 'Make inactive')
    const banner = page.getByTestId('accounts-action-error')
    await expect(banner).toContainText('sub-accounts inactive first')
    await rowAction(page, "Owner's Equity", 'Delete')
    const dialog = page.getByRole('dialog')
    await expect(dialog).toContainText('This account is used on journal lines')
    await expect(dialog).not.toContainText('sub-accounts inactive first')
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    await expect(banner).toHaveCount(0)
})

/** Two presses in one task, before the screen draws again. */
const pressTwice = (page: Page, name: string, within: 'account-panel' | 'delete') => {
    const area = within === 'delete' ? page.getByRole('dialog') : panel(page)
    return area.getByRole('button', { name, exact: true }).evaluate((button: HTMLElement) => {
        button.click()
        button.click()
    })
}

test('a second press of Save or Delete sends nothing more', async ({ page }) => {
    const writes = await holdWrites(page)
    await openSeededChart(page)
    const name = uniqueName('Twice')
    await createAccount(page, { name })

    await accountRow(page, name).getByText(name).click()
    await panel(page).getByLabel('Description').fill('changed')
    writes.start()
    await pressTwice(page, 'Save', 'account-panel')
    await writes.arrived()
    await expect(panel(page)).toBeVisible()
    await writes.accept()
    await expect(panel(page)).toHaveCount(0)
    expect(writes.count()).toBe(1)
    writes.stop()

    await rowAction(page, name, 'Delete')
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByRole('button', { name: 'Delete', exact: true })).toBeVisible()
    writes.start()
    await pressTwice(page, 'Delete', 'delete')
    await writes.arrived()
    // A second delete of one row fails in the page, sends nothing, and shows its error while the first one waits
    await expect(dialog.getByRole('button', { name: 'Delete', exact: true })).toBeDisabled()
    await expect(dialog.getByTestId('delete-account-dialog-body')).toHaveText(name)
    await writes.accept()
    await expect(dialog).toHaveCount(0)
    await expect(accountRow(page, name)).toHaveCount(0)
    expect(writes.count()).toBe(2)
})

test('a chart that did not load says so, and loads after another try', async ({ page }) => {
    const loads = await refuseAccountLoads(page)
    await openSeededChart(page, { expectRows: false })
    const failure = page.getByTestId('accounts-error')
    await expect(failure).toContainText('Could not load accounts')
    loads.allow()
    await failure.getByRole('button', { name: 'Retry' }).click()
    await expect(accountRow(page, 'Business Checking')).toBeVisible()
    await expect(failure).toHaveCount(0)
})
