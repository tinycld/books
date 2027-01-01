// The Books section of the settings, on a wide window. It is a list of rows at each width, so a phone run of these would
// repeat the same code. The tests make no book: books-lifecycle.spec.ts does that
import { expect, openSettingsItem, PHONE, test } from '@tinycld/core/e2e-helpers'
import {
    bookPath,
    MAIN_BOOK,
    openBooks,
    openSettingsSection,
    SECOND_BOOK,
    shown,
} from './helpers/book'

type Page = Parameters<typeof openBooks>[0]

async function openBooksSection(page: Page) {
    await openBooks(page)
    await openSettingsSection(page, 'books')
    await expect(page).toHaveURL(bookPath('settings/books'))
    await expect(shown(page, `books-book-row-${MAIN_BOOK.slug}`)).toBeVisible()
}

async function renameMain(page: Page, name: string) {
    await shown(page, `books-book-rename-${MAIN_BOOK.slug}`).click()
    await expect(page.getByTestId('books-book-rename-name')).toBeFocused()
    await page.getByTestId('books-book-rename-name').fill(name)
    await page.keyboard.press('ControlOrMeta+Enter')
    await expect(page.getByTestId('books-book-rename-dialog')).toHaveCount(0)
    await expect(shown(page, `books-book-name-${MAIN_BOOK.slug}`)).toHaveText(name)
}

test('the Books section lists both books, with their actions', async ({ page }) => {
    await openBooksSection(page)
    await expect(shown(page, `books-book-row-${SECOND_BOOK.slug}`)).toBeVisible()
    await expect(shown(page, `books-book-delete-${SECOND_BOOK.slug}`)).toBeVisible()
    await expect(shown(page, `books-book-rename-${MAIN_BOOK.slug}`)).toBeVisible()
    await expect(shown(page, `books-book-members-${MAIN_BOOK.slug}`)).toBeVisible()
    await expect(shown(page, 'books-book-new')).toBeVisible()
})

test('the settings of the app show the Books panel', async ({ page }) => {
    await openBooks(page)
    await openSettingsItem(page, 'Books', 'books')
    await expect(page).toHaveURL(/\/a\/settings\/books\/books$/)
    const panel = shown(page, 'books-settings-panel')
    await expect(panel.getByTestId(`books-book-row-${MAIN_BOOK.slug}`)).toBeVisible()
    await expect(panel.getByTestId('books-book-new')).toBeVisible()
})

test('a book can be renamed, and the row and the switcher show the name', async ({ page }) => {
    await openBooksSection(page)
    await renameMain(page, 'Main Renamed')
    await expect(shown(page, 'books-book-switcher')).toContainText('Main Renamed')
    await renameMain(page, MAIN_BOOK.name)
})

test('the New book dialog checks the slug before it sends anything', async ({ page }) => {
    await openBooksSection(page)
    await shown(page, 'books-book-new').click()
    const dialog = page.getByTestId('books-book-new-dialog')
    const slug = dialog.getByTestId('books-book-new-slug')
    const create = dialog.getByTestId('books-book-new-submit')
    await expect(dialog.getByTestId('books-book-new-name')).toBeFocused()

    // "sales" is a route of Books, so the slug made from the name moves off it
    await dialog.getByTestId('books-book-new-name').fill('Sales')
    await expect(slug).toHaveValue('sales-books')

    await slug.fill('settings')
    await create.click()
    await expect(dialog.getByText('Books uses this word. Choose another slug.')).toBeVisible()

    await slug.fill(MAIN_BOOK.slug)
    await create.click()
    await expect(dialog.getByText('Another book has this slug.')).toBeVisible()

    await slug.fill('sales-books')
    await dialog.getByRole('checkbox', { name: 'Chart of accounts' }).click()
    await create.click()
    await expect(dialog.getByText('Choose a book to copy from.')).toBeVisible()

    await dialog.getByTestId('books-book-new-cancel').click()
    await expect(dialog).toHaveCount(0)
    await expect(page.getByTestId('books-book-row-sales-books')).toHaveCount(0)
})

test('a wide window shows the sections beside the open one', async ({ page }) => {
    await openBooks(page)
    await shown(page, 'books-nav-settings').click()
    await expect(shown(page, 'books-settings-section-books')).toBeVisible()
    await expect(shown(page, 'books-settings-access')).toBeVisible()
    await shown(page, 'books-settings-section-books').click()
    await expect(shown(page, `books-book-row-${MAIN_BOOK.slug}`)).toBeVisible()
    await expect(shown(page, 'books-settings-section-access')).toBeVisible()
    await expect(page.getByTestId('books-settings-back')).toHaveCount(0)
})

test('a phone shows the list of the sections, then one with a way back', async ({ page }) => {
    await openBooks(page)
    await page.setViewportSize(PHONE)
    await shown(page, 'books-open-sidebar').click()
    await shown(page, 'books-nav-settings').click()
    await expect(page.getByTestId('books-settings-access')).toHaveCount(0)
    await shown(page, 'books-settings-section-access').click()
    await expect(shown(page, 'books-settings-access')).toBeVisible()
    await expect(page).toHaveURL(bookPath('settings/access'))
    await shown(page, 'books-settings-back').click()
    await expect(page).toHaveURL(bookPath('settings'))
    await expect(shown(page, 'books-settings-section-books')).toBeVisible()
})
