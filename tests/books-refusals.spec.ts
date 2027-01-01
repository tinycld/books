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
    dashboardHeading,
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

test('offline, a dialog says why, keeps the text and sends nothing', async ({ page }) => {
    // Each write of the page, and each delete of a book
    const held = await holdWrites(page, { call: 'books.deleteBook' })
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
    held.start()
    // The Enter key of the field must not send what the button cannot
    await name.press('Enter')
    await page.keyboard.press('ControlOrMeta+Enter')
    await expect(name).toHaveValue('Typed offline')
    await page.context().setOffline(false)
    await dialog.getByRole('button', { name: 'Cancel' }).click()

    await shown(page, `books-book-archive-${MAIN_BOOK.slug}`).click()
    const archive = page.getByTestId('books-book-archive-dialog')
    await page.context().setOffline(true)
    await expect(archive.getByText(OFFLINE)).toBeVisible()
    await expect(archive.getByTestId('books-book-archive-submit')).toBeDisabled()
    await page.keyboard.press('ControlOrMeta+Enter')
    await page.context().setOffline(false)
    await archive.getByRole('button', { name: 'Cancel' }).click()

    await shown(page, `books-book-delete-${SECOND_BOOK.slug}`).click()
    const remove = page.getByTestId('books-book-delete-dialog')
    await remove.getByTestId('books-book-delete-confirm').fill(SECOND_BOOK.name)
    await page.context().setOffline(true)
    await expect(remove.getByText(OFFLINE)).toBeVisible()
    await expect(remove.getByTestId('books-book-delete-submit')).toBeDisabled()
    await page.keyboard.press('ControlOrMeta+Enter')
    await page.context().setOffline(false)
    await remove.getByRole('button', { name: 'Cancel' }).click()

    // The writes go out in their order: one that a press above sent would be here before this one
    await shown(page, `books-book-rename-${MAIN_BOOK.slug}`).click()
    await name.fill('Renamed')
    await dialog.getByTestId('books-book-rename-submit').click()
    await held.arrived()
    expect(held.count()).toBe(1)
    await held.refuse('rule_denied')
})

test('a second Create after a lost answer gives the book of the first', async ({ page }) => {
    const held = await holdWrites(page, { call: 'books.createBook' })
    await openBooks(page)
    await openSettingsSection(page, 'books')
    const book = bookToMake('Lost')
    await shown(page, 'books-book-new').click()
    const dialog = page.getByTestId('books-book-new-dialog')
    await dialog.getByTestId('books-book-new-name').fill(book.name)
    held.start()
    await dialog.getByTestId('books-book-new-submit').click()
    await held.loseAnswer()
    await expect(dialog.getByTestId('books-book-new-errors')).toContainText(
        'The server did not answer.'
    )
    // The row of the book is here: its slug is the one of this attempt
    await expect(page.getByTestId(`books-book-row-${book.slug}`)).toBeAttached()
    held.stop()
    await dialog.getByTestId('books-book-new-submit').click()
    await expect(dashboardHeading(page)).toBeVisible()
    await expect(shown(page, 'books-book-switcher')).toContainText(book.name)

    await openSettingsSection(page, 'books')
    await deleteBook(page, book)
})

test('a second Delete after a lost answer closes the dialog', async ({ page }) => {
    const held = await holdWrites(page, { call: 'books.deleteBook' })
    await openBooks(page)
    await openSettingsSection(page, 'books')
    const book = bookToMake('Gone')
    await createBook(page, book)
    await openSettingsItem(page, 'Books', 'books')
    await shown(page, `books-book-delete-${book.slug}`).click()
    const dialog = page.getByTestId('books-book-delete-dialog')
    await dialog.getByTestId('books-book-delete-confirm').fill(book.name)
    held.start()
    await dialog.getByTestId('books-book-delete-submit').click()
    await held.loseAnswer()
    await expect(dialog.getByTestId('books-book-delete-errors')).toContainText(
        'The server did not answer.'
    )
    await expect(page.getByTestId(`books-book-row-${book.slug}`)).toHaveCount(0)
    held.stop()
    await dialog.getByTestId('books-book-delete-submit').click()
    await expect(dialog).toHaveCount(0)
})
