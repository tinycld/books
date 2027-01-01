// The life of a book as the owner, who is a Books admin: make, copy, archive, delete. Each test deletes the books that it
// makes. The screens and the dialogs are the same at each width
import {
    expect,
    holdWrites,
    loginAs,
    navigateToPackage,
    openSettings,
    openSettingsItem,
    test,
} from '@tinycld/core/e2e-helpers'
import {
    accessRow,
    bookToMake,
    createBook,
    dashboardHeading,
    deleteBook,
    inBook,
    MAIN_BOOK,
    openBooks,
    openSettingsSection,
    SECOND_BOOK,
    shown,
    switchToBook,
    toggleArchive,
} from './helpers/book'

type Page = Parameters<typeof openBooks>[0]

async function openBooksSection(page: Page) {
    await openBooks(page)
    await openSettingsSection(page, 'books')
}

test('a new book opens, and its delete on screen moves to another book', async ({ page }) => {
    await openBooksSection(page)
    const book = bookToMake('Lifecycle')
    await createBook(page, book)

    await openSettingsSection(page, 'books')
    await deleteBook(page, book)

    await expect(dashboardHeading(page)).toBeVisible()
    await expect(shown(page, 'books-book-switcher')).toContainText(MAIN_BOOK.name)
    await expect(page.getByTestId(`books-book-stack-${book.slug}`)).toHaveCount(0)
    await shown(page, 'books-book-switcher').click()
    await expect(page.getByTestId(`books-book-switcher-item-${SECOND_BOOK.slug}`)).toBeVisible()
    await expect(page.getByTestId(`books-book-switcher-item-${book.slug}`)).toHaveCount(0)
    await page.keyboard.press('Escape')

    // Back shows no screen of the deleted book
    await page.goBack()
    // the address is the subject: Back gives no address of the deleted book
    await expect(page).not.toHaveURL(inBook(book.slug))
})

test('a new book can copy another book', async ({ page }) => {
    await openBooksSection(page)
    const book = bookToMake('Copy')
    await shown(page, 'books-book-new').click()
    const dialog = page.getByTestId('books-book-new-dialog')
    await dialog.getByTestId('books-book-new-name').fill(book.name)
    await dialog.getByTestId('books-book-new-copy-from').click()
    await page.getByRole('menuitem', { name: MAIN_BOOK.name, exact: true }).click()
    await dialog.getByRole('checkbox', { name: 'Chart of accounts' }).click()
    await dialog.getByTestId('books-book-new-submit').click()
    await expect(dashboardHeading(page)).toBeVisible()
    await expect(shown(page, 'books-book-switcher')).toContainText(book.name)

    await openSettingsSection(page, 'books')
    await deleteBook(page, book)
})

test('a role in a book shows it to the member, at once', async ({ page, browser, newMember }) => {
    const member = await newMember()
    await openBooksSection(page)
    const book = bookToMake('Role')
    await createBook(page, book)

    const context = await browser.newContext()
    const theirs = await context.newPage()
    await loginAs(theirs, member.email, member.password)
    await navigateToPackage(theirs, 'books')
    // The member reads one book, so there is nothing to switch to
    await expect(shown(theirs, 'books-nav-dashboard')).toBeVisible()
    await expect(theirs.getByTestId('books-book-switcher')).toHaveCount(0)

    await openSettingsSection(page, 'access')
    const { userId } = await accessRow(page, member.email)
    const source = shown(page, `books-settings-access-source-${userId}`)
    const chip = shown(page, `books-settings-access-chip-${userId}`)
    await expect(chip).toHaveText('No access')
    await shown(page, `books-settings-access-book-role-${userId}`).click()
    await page.getByTestId(`books-settings-access-book-role-${userId}-read_only`).click()
    await expect(source).toHaveText('Role in this book')
    await expect(chip).toHaveText('Read-only')

    await switchToBook(theirs, book.slug)
    await context.close()

    await openSettingsSection(page, 'books')
    await deleteBook(page, book)
})

test('the members of an archived book cannot change', async ({ page, newMember }) => {
    const member = await newMember()
    await openBooksSection(page)
    const book = bookToMake('Archive')
    await createBook(page, book)
    await openSettingsSection(page, 'books')
    await toggleArchive(page, book.slug)
    await expect(shown(page, `books-book-archived-${book.slug}`)).toBeVisible()

    await shown(page, 'books-book-switcher').click()
    await expect(page.getByTestId('books-book-switcher-archived')).toBeVisible()
    await page.keyboard.press('Escape')

    await openSettingsSection(page, 'access')
    await expect(shown(page, 'books-settings-access-archived')).toHaveText(
        'This book is archived, so its members cannot change.'
    )
    const { userId } = await accessRow(page, member.email)
    await expect(page.getByTestId(`books-settings-access-book-role-${userId}`)).toHaveCount(0)
    await expect(page.getByTestId(`books-settings-access-level-${userId}`)).toHaveCount(0)

    await openSettingsSection(page, 'books')
    await toggleArchive(page, book.slug)
    await openSettingsSection(page, 'access')
    await expect(page.getByTestId('books-settings-access-archived')).toHaveCount(0)
    await accessRow(page, member.email)
    await expect(shown(page, `books-settings-access-book-role-${userId}`)).toBeVisible()

    await openSettingsSection(page, 'books')
    await deleteBook(page, book)
})

test('the settings of the app pick a book for the access', async ({ page }) => {
    await openBooks(page)
    await openSettingsItem(page, 'Access', 'books')
    const picker = shown(page, 'books-settings-book-picker')
    await expect(
        shown(page, 'books-settings-panel').getByText('Book', { exact: true })
    ).toBeVisible()
    await expect(
        shown(page, 'books-settings-panel').getByRole('button', { name: 'Open help' })
    ).toBeVisible()
    await expect(picker).toContainText(MAIN_BOOK.name)
    await picker.click()
    await page.getByRole('menuitem', { name: SECOND_BOOK.name, exact: true }).click()
    await expect(picker).toContainText(SECOND_BOOK.name)
    await expect(shown(page, 'books-settings-access')).toBeVisible()
})

test('the book choice of the app settings says which book is archived', async ({ page }) => {
    await openBooksSection(page)
    const book = bookToMake('Label')
    await createBook(page, book)
    await openSettingsSection(page, 'books')
    await toggleArchive(page, book.slug)

    await openSettingsItem(page, 'Access', 'books')
    await shown(page, 'books-settings-book-picker').click()
    await page.getByRole('menuitem', { name: `${book.name} (archived)`, exact: true }).click()
    await expect(shown(page, 'books-settings-access-archived')).toBeVisible()

    await navigateToPackage(page, 'books')
    await openSettingsSection(page, 'books')
    await deleteBook(page, book)
})

test('the Books section links its help', async ({ page }) => {
    await openBooksSection(page)
    await shown(page, 'books-books').getByRole('button', { name: 'Open help' }).click()
    await expect(page.getByText('Books for more than one company', { exact: true })).toBeVisible()
})

type Held = Awaited<ReturnType<typeof holdWrites>>
type MadeBook = ReturnType<typeof bookToMake>

/** The delete of the book on screen is sent, and the server has no call of it yet. */
async function startHeldDelete(page: Page, book: MadeBook, held: Held) {
    await shown(page, `books-book-delete-${book.slug}`).click()
    const dialog = page.getByTestId('books-book-delete-dialog')
    await dialog.getByTestId('books-book-delete-confirm').fill(book.name)
    held.start()
    await dialog.getByTestId('books-book-delete-submit').click()
    await held.arrived()
    return dialog
}

async function expectBooksLeftDeletedBook(page: Page, slug: string) {
    await expect(dashboardHeading(page)).toBeVisible()
    await expect(shown(page, 'books-book-switcher')).toContainText(MAIN_BOOK.name)
    await expect(page.getByTestId(`books-book-stack-${slug}`)).toHaveCount(0)
}

test('Back inside the book while its delete is sent lands on another book', async ({ page }) => {
    const held = await holdWrites(page, { call: 'books.deleteBook' })
    await openBooksSection(page)
    const book = bookToMake('Back')
    await createBook(page, book)
    await openSettingsSection(page, 'books')
    const dialog = await startHeldDelete(page, book, held)

    await page.goBack()
    await expect(dashboardHeading(page)).toBeVisible()
    await expect(shown(page, 'books-book-switcher')).toContainText(book.name)
    await held.accept()
    await expect(dialog).toHaveCount(0)
    await expectBooksLeftDeletedBook(page, book.slug)
})

test('leaving Books while a delete is sent does not hold the deleted book', async ({ page }) => {
    const held = await holdWrites(page, { call: 'books.deleteBook' })
    await openBooksSection(page)
    const book = bookToMake('Leave')
    await createBook(page, book)
    await openSettings(page)
    await navigateToPackage(page, 'books')
    await openSettingsSection(page, 'books')
    await openSettings(page)
    await navigateToPackage(page, 'books')
    await expect(shown(page, 'books-books')).toBeVisible()
    await expect(shown(page, 'books-book-switcher')).toContainText(book.name)
    const dialog = await startHeldDelete(page, book, held)

    // The dialog covers the rail, so the person leaves with Back
    await page.goBack()
    await expect(shown(page, 'settings-index')).toBeVisible()
    await held.accept()
    await expect(dialog).toHaveCount(0)
    // the address is the subject: the answer of the delete does not move the person out of the settings
    await expect(page).toHaveURL(/\/a\/settings$/)
    await openSettingsItem(page, 'Books', 'books')
    await expect(shown(page, `books-book-row-${MAIN_BOOK.slug}`)).toBeVisible()
    await expect(page.getByTestId(`books-book-row-${book.slug}`)).toHaveCount(0)

    await navigateToPackage(page, 'books')
    await expectBooksLeftDeletedBook(page, book.slug)
})

test('a delete in the settings of the app of the book that Books holds lands on another', async ({
    page,
}) => {
    await openBooksSection(page)
    const book = bookToMake('Held')
    await createBook(page, book)
    await expect(page.getByTestId(`books-book-stack-${book.slug}`)).toHaveCount(1)

    await openSettingsItem(page, 'Books', 'books')
    await deleteBook(page, book)
    // the address is the subject: a delete in the settings of the app does not move the person to Books
    await expect(page).toHaveURL(/\/a\/settings\/books\/books$/)

    await navigateToPackage(page, 'books')
    await expectBooksLeftDeletedBook(page, book.slug)
})
