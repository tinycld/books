import { expect, test } from '@playwright/test'
import { login, navigateToPackage } from '@tinycld/core/e2e-helpers'
import { bookUrl } from './book-path'

// Deep links need a URL load, so these use page.goto after the shared login.
test('a slug-less link opens the same screen and query in the current book', async ({ page }) => {
    await login(page)
    await navigateToPackage(page, 'books')
    await page.goto('/a/books/invoices/new?customerId=nobody')
    await expect(page).toHaveURL(bookUrl('invoices/new\\?customerId=nobody$'))
})

test('a reserved name in the slug place opens the screen in the current book', async ({ page }) => {
    await login(page)
    await navigateToPackage(page, 'books')
    await page.goto('/a/books/sales/invoices')
    await expect(page).toHaveURL(bookUrl('sales/invoices$'))
})

test('an unknown book says it cannot be opened and leads back', async ({ page }) => {
    await login(page)
    await navigateToPackage(page, 'books')
    await page.goto('/a/books/no-such-book/dashboard')
    await expect(page.getByTestId('books-book-missing')).toBeVisible()
    await page.getByTestId('books-book-missing-open').click()
    await expect(page).toHaveURL(bookUrl('dashboard$'))
})

test('an unknown screen inside a book says it cannot be opened, with no redirect loop', async ({
    page,
}) => {
    await login(page)
    await navigateToPackage(page, 'books')
    await page.goto('/a/books/main/no-such-screen')
    await expect(page.getByTestId('books-book-missing')).toBeVisible()
    await expect(page).toHaveURL(/\/a\/books\/main\/no-such-screen$/)
})

test('the bare Books link lands on the dashboard of the book', async ({ page }) => {
    await login(page)
    await navigateToPackage(page, 'books')
    await expect(page).toHaveURL(bookUrl('dashboard$'))
})
