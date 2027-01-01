// Two books side by side: each keeps its own page, and the sidebar changes between them
import { expect, navigateToPackage, openSettings, PHONE, test } from '@tinycld/core/e2e-helpers'
import {
    bookPath,
    inBook,
    MAIN_BOOK,
    openBooks,
    openSettingsSection,
    SECOND_BOOK,
    shown,
    switchToBook,
} from './helpers/book'

test('Members of another book keeps one copy of each book', async ({ page }) => {
    await openBooks(page)
    await openSettingsSection(page, 'books')
    await shown(page, `books-book-members-${SECOND_BOOK.slug}`).click()
    await expect(page).toHaveURL(bookPath('settings/access', SECOND_BOOK.slug))
    await shown(page, 'books-nav-dashboard').click()
    await switchToBook(page, MAIN_BOOK.slug)
    for (const { slug } of [MAIN_BOOK, SECOND_BOOK]) {
        await expect
            .poll(() => page.getByTestId(`books-book-stack-${slug}`).count())
            .toBeLessThan(2)
    }
})

test('Books opens the book that was shown last', async ({ page }) => {
    await openBooks(page)
    await switchToBook(page, SECOND_BOOK.slug)
    // A new load of the app, from a page outside Books: only the device knows the last book
    await openSettings(page)
    await page.reload()
    await navigateToPackage(page, 'books')
    await expect(page).toHaveURL(inBook(SECOND_BOOK.slug))
})

test('a phone changes the book from the drawer', async ({ page }) => {
    await openBooks(page)
    await page.setViewportSize(PHONE)
    await shown(page, 'books-open-sidebar').click()
    await switchToBook(page, SECOND_BOOK.slug)
    await expect(page).toHaveURL(bookPath('dashboard', SECOND_BOOK.slug))
})
