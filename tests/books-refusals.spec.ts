// What the dialogs of a book say when the server or the network does not take a change
import {
    expect,
    holdWrites,
    login,
    loginAs,
    openSettingsItem,
    TEST_USER_EMAIL,
    TEST_USER_PASSWORD,
    test,
} from '@tinycld/core/e2e-helpers'
import {
    bookToMake,
    createBook,
    deleteBook,
    MAIN_BOOK,
    openBooks,
    openSettingsSection,
    SECOND_BOOK,
    shown,
} from './helpers/book'

test('a slug that another person took shows at the slug', async ({ page, browser }) => {
    const held = await holdWrites(page, { call: 'books.createBook' })
    await openBooks(page)
    await openSettingsSection(page, 'books')
    const book = bookToMake('Taken')
    await shown(page, 'books-book-new').click()
    const dialog = page.getByTestId('books-book-new-dialog')
    await dialog.getByTestId('books-book-new-name').fill(book.name)
    held.start()
    await dialog.getByTestId('books-book-new-submit').click()
    await held.arrived()

    const context = await browser.newContext()
    const theirs = await context.newPage()
    await openBooks(theirs)
    await openSettingsSection(theirs, 'books')
    await createBook(theirs, book)

    held.stop()
    await held.accept()
    await expect(dialog.getByText('Another book has this slug.', { exact: true })).toBeVisible()
    await expect(dialog.getByTestId('books-book-new-name')).toHaveValue(book.name)

    await openSettingsSection(theirs, 'books')
    await deleteBook(theirs, book)
    await context.close()
})

test('a book that became the last one is not deleted', async ({
    page,
    browser,
    startSecondServer,
}) => {
    const server = await startSecondServer()
    const startAt = `${server.url}/a/settings`
    await loginAs(page, TEST_USER_EMAIL, TEST_USER_PASSWORD, { startAt })
    await openSettingsItem(page, 'Books', 'books')
    await shown(page, `books-book-delete-${SECOND_BOOK.slug}`).click()
    const dialog = page.getByTestId('books-book-delete-dialog')
    await dialog.getByTestId('books-book-delete-confirm').fill(SECOND_BOOK.name)

    const context = await browser.newContext()
    const theirs = await context.newPage()
    await loginAs(theirs, TEST_USER_EMAIL, TEST_USER_PASSWORD, { startAt })
    await openSettingsItem(theirs, 'Books', 'books')
    await deleteBook(theirs, MAIN_BOOK)
    await context.close()

    // The list of this page has one book now, and the dialog is still of the other
    await expect(page.getByTestId(`books-book-row-${MAIN_BOOK.slug}`)).toHaveCount(0)
    await dialog.getByTestId('books-book-delete-submit').click()
    await expect(dialog.getByTestId('books-book-delete-errors')).toContainText(
        'The last book cannot be deleted.'
    )
})

const OFFLINE = "You're offline — changes can't be saved right now"

test('offline, a dialog says why and keeps the text', async ({ page }) => {
    await login(page)
    await openSettingsItem(page, 'Books', 'books')
    await shown(page, 'books-book-new').click()
    const newDialog = page.getByTestId('books-book-new-dialog')
    await newDialog.getByTestId('books-book-new-name').fill('Offline book')
    await page.context().setOffline(true)
    await expect(newDialog.getByText(OFFLINE)).toBeVisible()
    await expect(newDialog.getByTestId('books-book-new-submit')).toBeDisabled()
    await expect(newDialog.getByTestId('books-book-new-name')).toHaveValue('Offline book')
    await page.context().setOffline(false)
    await expect(newDialog.getByTestId('books-book-new-submit')).toBeEnabled()
    await newDialog.getByTestId('books-book-new-cancel').click()

    await shown(page, `books-book-rename-${MAIN_BOOK.slug}`).click()
    const dialog = page.getByTestId('books-book-rename-dialog')
    const name = dialog.getByTestId('books-book-rename-name')
    await name.fill('Typed offline')
    await page.context().setOffline(true)
    await expect(dialog.getByText(OFFLINE)).toBeVisible()
    // The Enter key of the field must not send what the button cannot
    await name.press('Enter')
    await expect(name).toHaveValue('Typed offline')
    await expect(dialog.getByText(OFFLINE)).toBeVisible()
    await page.context().setOffline(false)
    await expect(dialog.getByTestId('books-book-rename-submit')).toBeEnabled()
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    await expect(shown(page, `books-book-name-${MAIN_BOOK.slug}`)).toHaveText(MAIN_BOOK.name)
})
