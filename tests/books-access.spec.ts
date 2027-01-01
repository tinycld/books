// A Books admin who is a member of the organization cannot read the core access of another person, so no screen says
// that it is or is not the source of a level
import { expect, loginAs, navigateToPackage, test } from '@tinycld/core/e2e-helpers'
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

test('a source of a level shows only to a person who can know it', async ({
    page,
    browser,
    newMember,
}) => {
    const booksAdmin = await newMember()
    const limited = await newMember()
    const plain = await newMember()
    await openBooks(page)
    await openSettingsSection(page, 'access')
    const adminRow = await accessRow(page, booksAdmin.email)
    await setLevel(page, adminRow.userId, 'admin')
    const plainRow = await accessRow(page, plain.email)
    const { userId } = await accessRow(page, limited.email)
    await setLevel(page, userId, 'read_only')
    await expect(source(page, userId)).toHaveText('Core access')
    // The role in the book now gives the same level as the access of core does
    await shown(page, `books-settings-access-book-role-${userId}`).click()
    await page.getByTestId(`books-settings-access-book-role-${userId}-read_only`).click()
    await expect(shown(page, `books-settings-access-book-role-${userId}`)).toContainText(
        'Read-only'
    )

    const context = await browser.newContext()
    const theirs = await context.newPage()
    await loginAs(theirs, booksAdmin.email, booksAdmin.password)
    await navigateToPackage(theirs, 'books')
    await openSettingsSection(theirs, 'access')

    await expect(shown(theirs, `books-settings-access-chip-${userId}`)).toHaveText('Read-only')
    await expect(source(theirs, userId)).toHaveCount(0)
    // Only full access to Books gives this level, so the source is known
    await expect(source(theirs, plainRow.userId)).toHaveText('Book default')
    await context.close()
})
