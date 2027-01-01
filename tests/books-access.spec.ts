// What the Access screen shows to each viewer, and that a panel of the app settings scrolls to its last person
import {
    expect,
    holdWrites,
    loginAs,
    navigateToPackage,
    openSettingsItem,
    PHONE,
    TEST_USER_EMAIL,
    test,
} from '@tinycld/core/e2e-helpers'
import { accessRow, openBooks, openSettingsSection, shown } from './helpers/book'

type Page = Parameters<typeof openBooks>[0]

async function setLevel(page: Page, userId: string, level: 'read_only' | 'admin') {
    await shown(page, `books-settings-access-level-${userId}`).click()
    await page.getByTestId(`books-settings-access-level-${userId}-${level}`).click()
    const label = level === 'admin' ? 'Admin' : 'Read-only'
    await expect(shown(page, `books-settings-access-chip-${userId}`)).toHaveText(label)
}

const source = (page: Page, userId: string) =>
    page.getByTestId(`books-settings-access-source-${userId}`)
const levelChoice = (page: Page, userId: string) =>
    page.getByTestId(`books-settings-access-level-${userId}`)

test('a Books admin who is a member sees each person as they are', async ({
    page,
    browser,
    newMember,
}) => {
    const booksAdmin = await newMember()
    const limited = await newMember()
    const guest = await newMember('guest')
    await openBooks(page)
    await openSettingsSection(page, 'access')
    const adminRow = await accessRow(page, booksAdmin.email)
    await setLevel(page, adminRow.userId, 'admin')
    const { userId } = await accessRow(page, limited.email)
    await setLevel(page, userId, 'read_only')
    await expect(source(page, userId)).toHaveText('Core access')
    const owner = await accessRow(page, TEST_USER_EMAIL)
    await expect(source(page, owner.userId)).toHaveText('Organization role')

    const context = await browser.newContext()
    const theirs = await context.newPage()
    await loginAs(theirs, booksAdmin.email, booksAdmin.password)
    await navigateToPackage(theirs, 'books')
    await openSettingsSection(theirs, 'access')

    // The search by email finds each person
    await accessRow(theirs, TEST_USER_EMAIL)
    await expect(shown(theirs, `books-settings-access-note-${owner.userId}`)).toHaveText(
        'Organization owner or admin'
    )
    await expect(levelChoice(theirs, owner.userId)).toHaveCount(0)
    await expect(source(theirs, owner.userId)).toHaveText('Organization role')

    await accessRow(theirs, limited.email)
    await expect(source(theirs, userId)).toHaveText('Core access')

    // A guest has no access of core, and no row
    const other = await accessRow(theirs, guest.email)
    await expect(shown(theirs, `books-settings-access-chip-${other.userId}`)).toHaveText(
        'No access'
    )
    await expect(source(theirs, other.userId)).toHaveText('Core access')
    await context.close()
})

test('an admin of one book cannot change a level', async ({ page, browser, newMember }) => {
    const bookAdmin = await newMember()
    const plain = await newMember()
    await openBooks(page)
    await openSettingsSection(page, 'access')
    const { userId } = await accessRow(page, bookAdmin.email)
    await shown(page, `books-settings-access-book-role-${userId}`).click()
    await page.getByTestId(`books-settings-access-book-role-${userId}-admin`).click()
    await expect(shown(page, `books-settings-access-chip-${userId}`)).toHaveText('Admin')

    const context = await browser.newContext()
    const theirs = await context.newPage()
    await loginAs(theirs, bookAdmin.email, bookAdmin.password)
    await navigateToPackage(theirs, 'books')
    await openSettingsSection(theirs, 'access')
    const other = await accessRow(theirs, plain.email)
    await expect(shown(theirs, `books-settings-access-note-${other.userId}`)).toHaveText(
        'Ask an organization owner or admin to change this.'
    )
    await expect(levelChoice(theirs, other.userId)).toBeDisabled()
    await context.close()
})

test('a refused level says why in the row', async ({ page, newMember }) => {
    const member = await newMember()
    const held = await holdWrites(page)
    await openBooks(page)
    await openSettingsSection(page, 'access')
    const { userId } = await accessRow(page, member.email)
    held.start()
    await shown(page, `books-settings-access-level-${userId}`).click()
    await page.getByTestId(`books-settings-access-level-${userId}-read_only`).click()
    await held.refuse('rule_denied')
    await expect(shown(page, `books-settings-access-refusal-${userId}`)).toBeVisible()
    await expect(shown(page, `books-settings-access-chip-${userId}`)).toHaveText('Bookkeeper')
})

/** Makes the window a phone, and waits for its layout: a wheel before that moves the wide one. */
async function toPhone(page: Page, height: number) {
    await page.setViewportSize({ width: PHONE.width, height })
    await expect(page.getByTestId('nav-more')).toBeVisible()
}

/** As a person does: a scroll by code would also move what no person can. */
async function scrollToEnd(page: Page, height: number) {
    await page.mouse.move(PHONE.width / 2, height / 2)
    await page.mouse.wheel(0, 20_000)
}

test('on a phone, the panels of the app settings scroll to their end', async ({
    page,
    newMember,
}) => {
    for (let count = 0; count < 8; count += 1) await newMember()
    await openBooks(page)
    await openSettingsItem(page, 'Access', 'books')
    await toPhone(page, PHONE.height)
    const rows = shown(page, 'books-settings-access').getByTestId(/^books-settings-access-row-/)
    await expect(rows.nth(8)).toBeAttached()
    await expect(rows.last()).not.toBeInViewport()
    await scrollToEnd(page, PHONE.height)
    await expect(rows.last()).toBeInViewport()
})

test('on a low phone window, the Books panel scrolls to its end', async ({ page }) => {
    await openBooks(page)
    await openSettingsItem(page, 'Books', 'books')
    await toPhone(page, 320)
    const last = shown(page, 'books-books')
        .getByTestId(/^books-book-members-/)
        .last()
    await expect(last).not.toBeInViewport()
    await scrollToEnd(page, 320)
    await expect(last).toBeInViewport()
})
