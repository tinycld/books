// A link is what these tests are about, so each one loads an address
import {
    expect,
    login,
    loginAs,
    TEST_COLLABORATOR_EMAIL,
    TEST_COLLABORATOR_PASSWORD,
    test,
} from '@tinycld/core/e2e-helpers'
import { bookPath, openBooks, SECOND_BOOK, shown } from './helpers/book'

const MISSING =
    'This page cannot be opened. The book or the screen may not exist, or you no longer have access.'

test('a link with no slug opens the same screen and query in the current book', async ({
    page,
}) => {
    await openBooks(page)
    // full load: the address is the subject
    await page.goto('/books/invoices/new?customerId=nobody')
    await expect(page).toHaveURL(bookPath('invoices/new\\?customerId=nobody'))
})

test('a reserved name in the slug place opens the screen in the current book', async ({ page }) => {
    await openBooks(page)
    // full load: the address is the subject
    await page.goto('/books/settings')
    await expect(page).toHaveURL(bookPath('settings'))
    await expect(shown(page, 'books-settings-section-books')).toBeVisible()
})

test('an unknown book says it cannot be opened and leads back', async ({ page }) => {
    await openBooks(page)
    // full load: the address is the subject
    await page.goto('/books/no-such-book/dashboard')
    await expect(shown(page, 'books-book-missing')).toContainText(MISSING)
    await shown(page, 'books-book-missing-open').click()
    await expect(page).toHaveURL(bookPath('dashboard'))
})

test('an unknown screen inside a book says it cannot be opened', async ({ page }) => {
    await openBooks(page)
    // full load: the address is the subject
    await page.goto('/books/main/no-such-screen')
    await expect(shown(page, 'books-book-missing')).toContainText(MISSING)
    await expect(page).toHaveURL(bookPath('no-such-screen'))
})

test('a link to a book with no access shows the same page as a wrong link', async ({ page }) => {
    await loginAs(page, TEST_COLLABORATOR_EMAIL, TEST_COLLABORATOR_PASSWORD)
    // full load: the address is the subject
    await page.goto(`/books/${SECOND_BOOK.slug}/dashboard`)
    await expect(shown(page, 'books-book-missing')).toContainText(MISSING)
    await expect(page.getByText(SECOND_BOOK.name)).toHaveCount(0)
})

test('the bare Books link lands on the dashboard of the book', async ({ page }) => {
    await login(page)
    // full load: the address is the subject
    await page.goto('/books')
    await expect(page).toHaveURL(bookPath('dashboard'))
})
