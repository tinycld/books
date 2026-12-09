import { expect, type Page, test } from '@playwright/test'
import { login, navigateToPackage } from '@tinycld/core/e2e-helpers'
import { BOOK_SLUG, bookUrl, SECOND_SLUG } from './book-path'
import { pressBooksNav } from './books-nav-helpers'
import { shownTestId } from './shown-test-id'

// The Books settings section, as the seeded owner (a Books admin), on a desktop window.
// The section is a list of rows at every width, so a phone run would repeat the same code.
//
// The e2e database holds two books: `main` and the seed's second book. Creating, archiving
// and deleting a book is covered by books-lifecycle.spec.ts, in its own project after this
// one. These tests create no book, because a third book, even for a moment, changes what
// parallel specs see (search meta, the switcher, the core Settings picker). The Delete rule for the last book cannot be seen here: no Books admin
// reads one book only (`bookActions` in tests/book-forms.test.ts covers it).

const DESKTOP = { width: 1280, height: 800 }

test.use({ viewport: DESKTOP })

async function openBooksSection(page: Page) {
    await login(page)
    await navigateToPackage(page, 'books')
    await pressBooksNav(page, 'settings')
    await shownTestId(page, 'books-settings-section-books').click()
    await expect(page).toHaveURL(bookUrl('settings/books$'))
    await expect(shownTestId(page, `books-book-row-${BOOK_SLUG}`)).toBeVisible()
}

async function renameBook(page: Page, name: string) {
    await shownTestId(page, `books-book-rename-${BOOK_SLUG}`).click()
    const field = page.getByTestId('books-book-rename-name')
    await field.fill(name)
    await page.getByTestId('books-book-rename-submit').click()
    await expect(page.getByTestId('books-book-rename-dialog')).toHaveCount(0)
    await expect(shownTestId(page, `books-book-name-${BOOK_SLUG}`)).toHaveText(name)
}

test("the Books section lists both books and offers Delete on the second book's row", async ({
    page,
}) => {
    await openBooksSection(page)
    await expect(shownTestId(page, `books-book-row-${SECOND_SLUG}`)).toBeVisible()
    await expect(shownTestId(page, `books-book-delete-${SECOND_SLUG}`)).toBeVisible()
    await expect(shownTestId(page, `books-book-rename-${BOOK_SLUG}`)).toBeVisible()
    await expect(shownTestId(page, `books-book-members-${BOOK_SLUG}`)).toBeVisible()
    await expect(shownTestId(page, 'books-book-new')).toBeVisible()
})

// Core Settings has no book in its URL, so the panel draws the same section through its
// own book scope and scroller.
test('core Settings shows the Books panel with the book', async ({ page }) => {
    await login(page)
    // Never press the rail during the redirect after the login: open a package first.
    await navigateToPackage(page, 'books')
    await page.getByTestId('nav-settings').click()
    const index = page.getByTestId('settings-index')
    await index.waitFor({ state: 'visible' })
    await index.getByTestId('settings-org-books-books').click()
    await expect(page).toHaveURL(/\/a\/settings\/books\/books$/)
    const panel = shownTestId(page, 'books-settings-panel')
    await expect(panel.getByTestId(`books-book-row-${BOOK_SLUG}`)).toBeVisible()
    await expect(panel.getByTestId('books-book-new')).toBeVisible()
})

test('a book can be renamed and the name shows in the row', async ({ page }) => {
    await openBooksSection(page)
    const original = await shownTestId(page, `books-book-name-${BOOK_SLUG}`).innerText()
    try {
        await renameBook(page, 'Main Renamed')
    } finally {
        // Other specs read the book's name, so it goes back at once.
        await renameBook(page, original)
    }
})

test('the New book dialog checks the slug before it sends anything', async ({ page }) => {
    await openBooksSection(page)
    await shownTestId(page, 'books-book-new').click()
    const dialog = page.getByTestId('books-book-new-dialog')
    const slug = dialog.getByTestId('books-book-new-slug')
    const create = dialog.getByTestId('books-book-new-submit')

    // "sales" is a Books route, so the slug made from the name moves off it.
    await dialog.getByTestId('books-book-new-name').fill('Sales')
    await expect(slug).toHaveValue('sales-books')

    await slug.fill('settings')
    await create.click()
    await expect(dialog.getByText('Books uses this word. Choose another slug.')).toBeVisible()

    await slug.fill(BOOK_SLUG)
    await create.click()
    await expect(dialog.getByText('Another book has this slug.')).toBeVisible()

    await slug.fill('sales-books')
    await dialog.getByRole('checkbox', { name: 'Chart of accounts' }).click()
    await create.click()
    await expect(dialog.getByText('Choose a book to copy from.')).toBeVisible()

    await dialog.getByTestId('books-book-new-cancel').click()
    await expect(dialog).toHaveCount(0)
    // Cancel made no book.
    await expect(shownTestId(page, `books-book-row-${BOOK_SLUG}`)).toBeVisible()
    await expect(page.getByTestId('books-book-row-sales-books')).toHaveCount(0)
})
