// A guest with no level in Books: the role in one book is the whole grant
import { expect, loginAs, navigateToPackage, test } from '@tinycld/core/e2e-helpers'
import {
    accessRow,
    openBooks,
    openSettingsSection,
    SECOND_BOOK,
    shown,
    switchToBook,
} from './helpers/book'
import { createAccount, showChart, uniqueName } from './helpers/chart'

test('a guest opens only the book of the membership, and writes in it by the role', async ({
    page,
    browser,
    newMember,
}) => {
    const guest = await newMember('guest')
    await openBooks(page)
    await switchToBook(page, SECOND_BOOK.slug)
    await openSettingsSection(page, 'access')
    const { userId } = await accessRow(page, guest.email)

    await expect(shown(page, `books-settings-access-level-hint-${userId}`)).toContainText(
        'For all books'
    )
    // The menu offers no admin, as a level or as a role in the book
    const level = `books-settings-access-level-${userId}`
    await shown(page, level).click()
    await expect(page.getByTestId(`${level}-bookkeeper`)).toBeVisible()
    await expect(page.getByTestId(`${level}-admin`)).toHaveCount(0)
    await page.keyboard.press('Escape')
    const role = `books-settings-access-book-role-${userId}`
    await shown(page, role).click()
    await expect(page.getByTestId(`${role}-default`)).toHaveText('No role in this book')
    await expect(page.getByTestId(`${role}-admin`)).toHaveCount(0)
    await page.getByTestId(`${role}-bookkeeper`).click()
    await expect(shown(page, `books-settings-access-chip-${userId}`)).toHaveText('Bookkeeper')
    await expect(page.getByTestId(`books-settings-access-source-${userId}`)).toHaveText(
        'Role in this book'
    )

    const context = await browser.newContext()
    const theirs = await context.newPage()
    await loginAs(theirs, guest.email, guest.password)
    await navigateToPackage(theirs, 'books')
    await expect(shown(theirs, `books-book-stack-${SECOND_BOOK.slug}`)).toBeVisible()
    await showChart(theirs)
    // One book, so no switcher. No settings, so no way to New book
    await expect(theirs.getByTestId('books-book-switcher')).toHaveCount(0)
    await expect(theirs.getByTestId('books-nav-settings')).toHaveCount(0)
    await createAccount(theirs, { name: uniqueName('Guest') })
    await context.close()
})
