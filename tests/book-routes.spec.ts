// A link is what these tests are about, so each one loads an address
import {
    expect,
    login,
    loginAs,
    TEST_COLLABORATOR_EMAIL,
    TEST_COLLABORATOR_PASSWORD,
    test,
} from '@tinycld/core/e2e-helpers'
import {
    bookPath,
    booksStart,
    dashboardHeading,
    MAIN_BOOK,
    SECOND_BOOK,
    shown,
} from './helpers/book'

const MISSING =
    'This page cannot be opened. The book or the screen may not exist, or you no longer have access.'

test('a link with no slug opens the same screen and query in the current book', async ({
    page,
}) => {
    await login(page)
    const books = await booksStart(page)
    // full load: the address is the subject
    await page.goto(`${books}/invoices/new?customerId=nobody`)
    // the address is the subject: the current book is put before the screen, and the query stays
    await expect(page).toHaveURL(bookPath('invoices/new\\?customerId=nobody'))
})

test('a reserved name in the slug place opens the screen in the current book', async ({ page }) => {
    await login(page)
    const books = await booksStart(page)
    // full load: the address is the subject
    await page.goto(`${books}/settings`)
    // the address is the subject: the reserved name is read as a screen, and the current book is put before it
    await expect(page).toHaveURL(bookPath('settings'))
    await expect(shown(page, 'books-settings-section-books')).toBeVisible()
})

test('an unknown book says it cannot be opened and leads back', async ({ page }) => {
    await login(page)
    const books = await booksStart(page)
    // full load: the address is the subject
    await page.goto(`${books}/no-such-book/dashboard`)
    await expect(shown(page, 'books-book-missing')).toContainText(MISSING)
    await shown(page, 'books-book-missing-open').click()
    await expect(dashboardHeading(page)).toBeVisible()
    await expect(shown(page, 'books-book-switcher')).toContainText(MAIN_BOOK.name)
})

test('an unknown screen inside a book says it cannot be opened', async ({ page }) => {
    await login(page)
    const books = await booksStart(page)
    // full load: the address is the subject
    await page.goto(`${books}/${MAIN_BOOK.slug}/no-such-screen`)
    await expect(shown(page, 'books-book-missing')).toContainText(MISSING)
    // the address is the subject: the wrong address stays, with no redirect
    await expect(page).toHaveURL(bookPath('no-such-screen'))
})

test('a link to a book with no access shows the same page as a wrong link', async ({ page }) => {
    await loginAs(page, TEST_COLLABORATOR_EMAIL, TEST_COLLABORATOR_PASSWORD)
    const books = await booksStart(page)
    // full load: the address is the subject
    await page.goto(`${books}/${SECOND_BOOK.slug}/dashboard`)
    await expect(shown(page, 'books-book-missing')).toContainText(MISSING)
    await expect(page.getByText(SECOND_BOOK.name)).toHaveCount(0)
})

test('a member who has no section of the settings reads why', async ({ page }) => {
    await loginAs(page, TEST_COLLABORATOR_EMAIL, TEST_COLLABORATOR_PASSWORD)
    const books = await booksStart(page)
    const note = shown(page, 'books-settings-panel-admin-only')
    // full load: the address is the subject
    await page.goto(`${books}/${MAIN_BOOK.slug}/settings`)
    await expect(note).toBeVisible()
    // full load: the address is the subject
    await page.goto(`${books}/${MAIN_BOOK.slug}/settings/books`)
    await expect(note).toBeVisible()
    await expect(page.getByTestId('books-books')).toHaveCount(0)
})

test('the bare Books link lands on the dashboard of the book', async ({ page }) => {
    await login(page)
    const books = await booksStart(page)
    // full load: the address is the subject
    await page.goto(books)
    // the address is the subject: the bare link becomes the address of the dashboard of a book
    await expect(page).toHaveURL(bookPath('dashboard'))
})
