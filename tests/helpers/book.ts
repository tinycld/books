import { expect, login, navigateToPackage } from '@tinycld/core/e2e-helpers'
import { MAIN_BOOK, SECOND_BOOK } from '../../shared/seed-data/books'

export { MAIN_BOOK, SECOND_BOOK }

type Page = Parameters<typeof login>[0]

// The build decides where Books is, and a spec cannot import `packageHref`: core can put each package below `/a`
const HOME = ':\\d+(/a)?/books'

/** The address of a screen of a book, from the port of the server to the end. */
export const bookPath = (rest: string, slug: string = MAIN_BOOK.slug) =>
    new RegExp(`${HOME}/${slug}/${rest}$`)

/** An address of a screen of the book `slug`, whatever the screen. */
export const inBook = (slug: string) => new RegExp(`${HOME}/${slug}(/|$)`)

/** The path of Books in this build, from the address that its link in the app opens. */
export async function booksStart(page: Page) {
    await navigateToPackage(page, 'books')
    // the address is the subject: the path of Books is read from it on the next line
    await expect(page).toHaveURL(bookPath('dashboard'))
    return new URL(page.url()).pathname.replace(`/${MAIN_BOOK.slug}/dashboard`, '')
}

/** The stack keeps the pages behind the shown one, so a test id can be there more than one time. */
export const shown = (page: Page, testId: string) =>
    page.getByTestId(testId).filter({ visible: true })

/** The title of the dashboard. Also found below a dialog, which hides the page from a screen reader. */
export const dashboardHeading = (page: Page) =>
    page
        .getByRole('heading', { name: 'Dashboard', exact: true, includeHidden: true })
        .filter({ visible: true })

export async function openBooks(page: Page) {
    await login(page)
    await navigateToPackage(page, 'books')
    await expect(dashboardHeading(page)).toBeVisible()
}

/**
 * From a page of the shown book, on a wide window. The first section shows with the settings, and a press of it keeps
 * the address.
 */
export async function openSettingsSection(page: Page, section: 'books' | 'access') {
    await shown(page, 'books-nav-settings').click()
    await shown(page, `books-settings-section-${section}`).click()
    await expect(
        shown(page, section === 'books' ? 'books-books' : 'books-settings-access')
    ).toBeVisible()
}

export async function switchToBook(page: Page, slug: string) {
    await shown(page, 'books-book-switcher').click()
    await page.getByTestId(`books-book-switcher-item-${slug}`).click()
    await expect(shown(page, `books-book-stack-${slug}`)).toBeVisible()
}

export interface MadeBook {
    name: string
    slug: string
}

/** A book that no other test has: the tests of a worker share its database. */
export function bookToMake(kind: string): MadeBook {
    const stamp = `${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`
    return { name: `${kind} ${stamp}`, slug: `${kind.toLowerCase()}-${stamp}` }
}

/** From the Books section. The new book opens on its dashboard. */
export async function createBook(page: Page, book: MadeBook) {
    await shown(page, 'books-book-new').click()
    const dialog = page.getByTestId('books-book-new-dialog')
    await dialog.getByTestId('books-book-new-name').fill(book.name)
    await expect(dialog.getByTestId('books-book-new-slug')).toHaveValue(book.slug)
    await dialog.getByTestId('books-book-new-submit').click()
    await expect(dashboardHeading(page)).toBeVisible()
    await expect(shown(page, 'books-book-switcher')).toContainText(book.name)
}

/** From the Books section. */
export async function deleteBook(page: Page, book: MadeBook) {
    await shown(page, `books-book-delete-${book.slug}`).click()
    const dialog = page.getByTestId('books-book-delete-dialog')
    await dialog.getByTestId('books-book-delete-confirm').fill(book.name)
    await dialog.getByTestId('books-book-delete-submit').click()
    await expect(dialog).toHaveCount(0)
}

/** Archives or unarchives from the Books section. */
export async function toggleArchive(page: Page, slug: string) {
    await shown(page, `books-book-archive-${slug}`).click()
    const dialog = page.getByTestId('books-book-archive-dialog')
    await dialog.getByTestId('books-book-archive-submit').click()
    await expect(dialog).toHaveCount(0)
}

/** The row of a person on the Access screen, and the id of that person. */
export async function accessRow(page: Page, email: string) {
    await shown(page, 'books-settings-access-search').fill(email)
    const row = shown(page, 'books-settings-access').getByTestId(/^books-settings-access-row-/)
    await expect(row).toHaveCount(1)
    const testId = await row.getAttribute('data-testid')
    const userId = String(testId).replace('books-settings-access-row-', '')
    return { row, userId }
}
