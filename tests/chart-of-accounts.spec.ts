// The chart of accounts: the tree, the account panel, the menu of a row and the delete. The seeded chart is in the
// second book. A test that changes the chart makes accounts of its own names
import { expect, loginAs, navigateToPackage, PHONE, test } from '@tinycld/core/e2e-helpers'
import { accessRow, openSettingsSection, SECOND_BOOK, shown } from './helpers/book'
import {
    accountRow,
    choose,
    createAccount,
    fillAccount,
    openSeededChart,
    panel,
    rowAction,
    showChart,
    uniqueName,
} from './helpers/chart'

test('the tree folds, filters and hides the inactive accounts', async ({ page }) => {
    await openSeededChart(page)
    await expect(page.getByTestId('account-table')).toBeVisible()
    await expect(accountRow(page, 'Old Petty Cash')).toHaveCount(0)

    await page.getByRole('button', { name: 'Collapse Software Subscriptions' }).click()
    await expect(accountRow(page, 'Design Tools')).toHaveCount(0)
    await expect(accountRow(page, 'Software Subscriptions')).toContainText('incl. sub-accounts')
    await page.getByRole('button', { name: 'Expand Software Subscriptions' }).click()
    await expect(accountRow(page, 'Design Tools')).toBeVisible()

    await page.getByTestId('account-toggle-all').click()
    await expect(accountRow(page, 'Design Tools')).toHaveCount(0)
    await expect(page.getByTestId('account-toggle-all')).toHaveText('Expand all')
    await page.getByTestId('account-toggle-all').click()

    await page.getByTestId('account-search').fill('design')
    await expect(accountRow(page, 'Software Subscriptions')).toBeVisible()
    await expect(accountRow(page, 'Business Checking')).toHaveCount(0)
    await page.getByTestId('account-search').fill('no such account')
    await expect(page.getByTestId('accounts-empty')).toContainText('No accounts match')
    await page.getByRole('button', { name: 'Clear filters' }).click()

    await page.getByTestId('account-filter-equity').click()
    await expect(accountRow(page, "Owner's Equity")).toBeVisible()
    await expect(accountRow(page, 'Business Checking')).toHaveCount(0)
    await page.getByTestId('account-filter-equity').click()

    await page.getByTestId('account-show-inactive').click()
    await expect(accountRow(page, 'Old Petty Cash')).toContainText('Inactive')

    await page.getByRole('button', { name: 'Name', exact: true }).click()
    await expect(page.getByTestId(/^account-row-/).first()).toContainText('Business Checking')
    await page.getByRole('button', { name: 'Name', exact: true }).click()
    await expect(page.getByTestId(/^account-row-/).first()).toContainText('Software Subscriptions')
})

test('a row opens the panel, and a used account keeps its type', async ({ page }) => {
    await openSeededChart(page)
    const row = accountRow(page, 'Business Checking')
    await row.getByText('Business Checking').click()
    await expect(panel(page).getByLabel('Account name')).toHaveValue('Business Checking')
    await expect(panel(page)).toContainText(
        'This account is used on 3 journal lines, so its type cannot change.'
    )
    await expect(panel(page).getByTestId('account-type')).toBeDisabled()
    await panel(page).getByRole('button', { name: 'Cancel' }).click()
    await expect(panel(page)).toHaveCount(0)

    // The open panel can leave room for cards only, so wait for the table before a row takes the focus
    await expect(page.getByTestId('account-table')).toBeVisible()
    await row.focus()
    await page.keyboard.press('Enter')
    await expect(panel(page)).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(panel(page)).toHaveCount(0)
    await expect(page.getByTestId('account-table')).toBeVisible()
    await row.focus()
    await page.keyboard.press(' ')
    await expect(panel(page)).toBeVisible()

    // Another row gives the panel its own values
    await accountRow(page, 'Software Subscriptions').getByText('Software Subscriptions').click()
    await expect(panel(page).getByLabel('Account name')).toHaveValue('Software Subscriptions')
    await expect(panel(page)).toContainText("Sub-accounts share their parent's type.")
})

test('a new account has its checks, and Save and new keeps the panel', async ({ page }) => {
    await openSeededChart(page)
    await page.getByTestId('account-new-toolbar').click()
    await expect(panel(page).getByLabel('Account name')).toBeFocused()
    await panel(page).getByRole('button', { name: 'Save', exact: true }).click()
    const errors = page.getByTestId('account-form-errors')
    await expect(errors).toContainText('Account name is required')
    await expect(errors).toContainText('Choose an account type')

    const first = uniqueName('First')
    await fillAccount(page, { name: first, number: '6100' })
    await panel(page).getByRole('button', { name: 'Save', exact: true }).click()
    await expect(errors).toContainText('An account with this number exists.')
    await panel(page).getByLabel('Account number').fill('')
    await panel(page).getByRole('button', { name: 'Save and new' }).click()
    await expect(accountRow(page, first)).toBeVisible()
    await expect(panel(page).getByLabel('Account name')).toHaveValue('')

    await fillAccount(page, { name: first })
    await panel(page).getByRole('button', { name: 'Save', exact: true }).click()
    await expect(errors).toContainText('An account with this name exists.')

    const second = uniqueName('Second')
    await panel(page).getByLabel('Account name').fill(second)
    await page.keyboard.press('ControlOrMeta+Enter')
    await expect(panel(page)).toHaveCount(0)
    await expect(accountRow(page, second)).toBeVisible()
})

test('a sub-account is below its parent, and inactive accounts keep the order', async ({
    page,
}) => {
    await openSeededChart(page)
    const parent = uniqueName('Parent')
    const child = uniqueName('Child')
    await createAccount(page, { name: parent })
    await rowAction(page, parent, 'Add sub-account')
    await expect(panel(page)).toContainText('New sub-account')
    await panel(page).getByLabel('Account name').fill(child)
    await choose(page, 'detail-type', 'Utilities')
    await panel(page).getByRole('button', { name: 'Save', exact: true }).click()
    await expect(accountRow(page, child)).toBeVisible()

    await rowAction(page, parent, 'Make inactive')
    await expect(page.getByTestId('accounts-action-error')).toContainText(
        'Make the 1 active sub-accounts inactive first.'
    )
    await page.getByRole('button', { name: 'Dismiss' }).click()

    // Both ticked: the sub-account goes first
    await page.getByRole('checkbox', { name: `Select ${parent}` }).click()
    await page.getByRole('checkbox', { name: `Select ${child}` }).click()
    await page.getByTestId('account-batch-actions').click()
    await page.getByRole('menuitem', { name: 'Make inactive' }).click()
    await expect(accountRow(page, parent)).toHaveCount(0)
    await expect(accountRow(page, child)).toHaveCount(0)
    await expect(page.getByTestId('account-batch-actions')).toBeDisabled()

    await page.getByTestId('account-show-inactive').click()
    await rowAction(page, child, 'Make active')
    await expect(page.getByTestId('accounts-action-error')).toContainText(
        'Make the parent account active first.'
    )
    await page.getByRole('button', { name: 'Dismiss' }).click()
    await rowAction(page, parent, 'Make active')
    await expect(accountRow(page, parent)).not.toContainText('Inactive')
})

test('a used account cannot be deleted, and an unused one can', async ({ page }) => {
    await openSeededChart(page)
    const dialog = page.getByRole('dialog')
    await rowAction(page, "Owner's Equity", 'Delete')
    await expect(dialog).toContainText('This account is used on journal lines')
    await expect(dialog).toContainText('It cannot be deleted. Make it inactive')
    await expect(dialog.getByRole('button', { name: 'Delete', exact: true })).toHaveCount(0)
    await expect(dialog.getByRole('button', { name: 'Make inactive' })).toBeVisible()
    await dialog.getByRole('button', { name: 'Cancel' }).click()

    const name = uniqueName('Unused')
    await createAccount(page, { name })
    await rowAction(page, name, 'Delete')
    await dialog.getByRole('button', { name: 'Delete', exact: true }).click()
    await expect(dialog).toHaveCount(0)
    await expect(accountRow(page, name)).toHaveCount(0)
})

test('a change of another person reaches the open panel', async ({ page, browser }) => {
    await openSeededChart(page)
    const name = uniqueName('Shared')
    await createAccount(page, { name })

    const context = await browser.newContext()
    const theirs = await context.newPage()
    await openSeededChart(theirs)
    await accountRow(theirs, name).getByText(name).click()
    await expect(panel(theirs).getByLabel('Account name')).toHaveValue(name)

    await rowAction(page, name, 'Delete')
    await page.getByRole('dialog').getByRole('button', { name: 'Delete', exact: true }).click()
    await expect(panel(theirs)).toContainText('This account no longer exists')
    await expect(panel(theirs).getByRole('button', { name: 'Save', exact: true })).toBeDisabled()
    await context.close()
})

test('a member who only reads has no control that writes', async ({ page, browser, newMember }) => {
    const member = await newMember()
    await openSeededChart(page)
    await openSettingsSection(page, 'access')
    const { userId } = await accessRow(page, member.email)
    await shown(page, `books-settings-access-book-role-${userId}`).click()
    await page.getByTestId(`books-settings-access-book-role-${userId}-read_only`).click()
    await expect(shown(page, `books-settings-access-chip-${userId}`)).toHaveText('Read-only')

    const context = await browser.newContext()
    const theirs = await context.newPage()
    await loginAs(theirs, member.email, member.password)
    await navigateToPackage(theirs, 'books')
    // The member reads the main book by its default level, and this one by the role
    await shown(theirs, 'books-book-switcher').click()
    await theirs.getByTestId(`books-book-switcher-item-${SECOND_BOOK.slug}`).click()
    await showChart(theirs)
    await expect(accountRow(theirs, 'Business Checking')).toBeVisible()
    await expect(theirs.getByTestId('account-new-toolbar')).toHaveCount(0)
    await expect(theirs.getByTestId('account-import-link')).toHaveCount(0)
    await expect(theirs.getByTestId('account-batch-actions')).toHaveCount(0)
    await expect(theirs.getByRole('checkbox', { name: /^Select / })).toHaveCount(0)
    await expect(theirs.getByRole('button', { name: /^Actions for / })).toHaveCount(0)
    await accountRow(theirs, 'Business Checking').getByText('Business Checking').click()
    await expect(panel(theirs).getByLabel('Account name')).not.toBeEditable()
    await expect(panel(theirs).getByRole('button', { name: 'Save', exact: true })).toHaveCount(0)
    await panel(theirs).getByRole('button', { name: 'Close', exact: true }).click()
    await context.close()
})

test('a phone shows cards, and makes an account from the title', async ({ page }) => {
    await openSeededChart(page)
    await page.setViewportSize(PHONE)
    await expect(
        page.getByTestId(/^account-card-/).filter({ hasText: 'Business Checking' })
    ).toBeVisible()
    await expect(page.getByTestId('account-table')).toHaveCount(0)
    const isSideways = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth
    )
    expect(isSideways).toBe(false)

    await page.getByTestId('account-filter-button').click()
    await page.getByTestId('account-show-inactive').click()
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('account-filter-button')).toHaveText('Filters (1)')
    await expect(
        page.getByTestId(/^account-card-/).filter({ hasText: 'Old Petty Cash' })
    ).toBeVisible()

    const name = uniqueName('Phone')
    await page.getByTestId('account-new-header').click()
    await fillAccount(page, { name })
    await panel(page).getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.getByTestId(/^account-card-/).filter({ hasText: name })).toBeVisible()
})

test('a book with no account says so, and the screen links its help', async ({ page }) => {
    await openSeededChart(page)
    await shown(page, 'books-book-switcher').click()
    await page.getByTestId('books-book-switcher-item-main').click()
    await showChart(page)
    await expect(shown(page, 'accounts-empty')).toContainText('No accounts yet')
    await expect(page.getByTestId('account-empty-import')).toBeVisible()
    await expect(
        shown(page, 'accounts-empty').getByRole('button', { name: 'New account' })
    ).toBeVisible()
    await page.getByRole('button', { name: 'Open help' }).filter({ visible: true }).click()
    await expect(page.getByText('Read the tree', { exact: true })).toBeVisible()
})
