// Two books side by side: each keeps its own page, and the sidebar changes between them
import {
    expect,
    navigateToPackage,
    openSettings,
    openSettingsItem,
    PHONE,
    test,
} from '@tinycld/core/e2e-helpers'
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

type Page = Parameters<typeof openBooks>[0]

async function openMembersFromAppSettings(page: Page, slug: string) {
    await openSettingsItem(page, 'Books', 'books')
    await shown(page, `books-book-members-${slug}`).click()
    await expect(page).toHaveURL(bookPath('settings/access', slug))
}

const stacksOf = (page: Page, slug: string) => page.getByTestId(`books-book-stack-${slug}`)

test('Members from the app settings of a book that Books holds keeps one copy', async ({
    page,
}) => {
    await openBooks(page)
    await switchToBook(page, SECOND_BOOK.slug)
    await openMembersFromAppSettings(page, MAIN_BOOK.slug)
    await expect(stacksOf(page, MAIN_BOOK.slug)).toHaveCount(1)
    await expect(stacksOf(page, SECOND_BOOK.slug)).toHaveCount(0)
})

test('Members from the app settings of the top book or a new one keeps one copy', async ({
    page,
}) => {
    await openBooks(page)
    await openMembersFromAppSettings(page, MAIN_BOOK.slug)
    await expect(stacksOf(page, MAIN_BOOK.slug)).toHaveCount(1)
    await expect(stacksOf(page, SECOND_BOOK.slug)).toHaveCount(0)

    await openMembersFromAppSettings(page, SECOND_BOOK.slug)
    await expect(stacksOf(page, SECOND_BOOK.slug)).toHaveCount(1)
    // On web the browser has the history, and the book below leaves the screen tree
    await expect(stacksOf(page, MAIN_BOOK.slug)).toHaveCount(0)
})
