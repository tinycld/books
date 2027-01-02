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
    dashboardHeading,
    MAIN_BOOK,
    openBooks,
    openSettingsSection,
    SECOND_BOOK,
    shown,
    switchToBook,
} from './helpers/book'
import { findItem, makeDraft, openJournal, showList, uniqueName } from './helpers/journal'

test('Members of another book keeps one copy of each book', async ({ page }) => {
    await openBooks(page)
    await openSettingsSection(page, 'books')
    await shown(page, `books-book-members-${SECOND_BOOK.slug}`).click()
    await expect(shown(page, 'books-settings-access')).toBeVisible()
    await expect(shown(page, 'books-book-switcher')).toContainText(SECOND_BOOK.name)
    await shown(page, 'books-nav-dashboard').click()
    await switchToBook(page, MAIN_BOOK.slug)
    await expect(page.getByTestId(`books-book-stack-${MAIN_BOOK.slug}`)).toHaveCount(1)
    await expect(page.getByTestId(`books-book-stack-${SECOND_BOOK.slug}`)).toHaveCount(0)
})

test('Books opens the book that was shown last', async ({ page }) => {
    await openBooks(page)
    await switchToBook(page, SECOND_BOOK.slug)
    // A new load of the app, from a page outside Books: only the device knows the last book
    await openSettings(page)
    await page.reload()
    await navigateToPackage(page, 'books')
    await expect(shown(page, 'books-book-switcher')).toContainText(SECOND_BOOK.name)
})

test('a phone changes the book from the drawer', async ({ page }) => {
    await openBooks(page)
    await page.setViewportSize(PHONE)
    await shown(page, 'books-open-sidebar').click()
    await switchToBook(page, SECOND_BOOK.slug)
    await expect(dashboardHeading(page)).toBeVisible()
})

type Page = Parameters<typeof openBooks>[0]

async function openMembersFromAppSettings(page: Page, slug: string) {
    await openSettingsItem(page, 'Books', 'books')
    await shown(page, `books-book-members-${slug}`).click()
    await expect(shown(page, 'books-settings-access')).toBeVisible()
    await expect(shown(page, `books-book-stack-${slug}`)).toBeVisible()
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

test("another book's entry is not found in this book", async ({ page }) => {
    const memo = uniqueName('Other book')
    await openJournal(page)
    await makeDraft(page, memo)
    const id = await findItem(page, memo)
    await switchToBook(page, MAIN_BOOK.slug)
    await showList(page)
    // The test is about the address: the id of the second book's entry in the path of the first book
    await page.evaluate(entry => {
        window.history.pushState({}, '', `${window.location.pathname}/${entry}`)
        window.dispatchEvent(new PopStateEvent('popstate'))
    }, id)
    await expect(shown(page, 'entry-not-found')).toBeVisible()
    await expect(page.getByText(memo)).toHaveCount(0)
})
