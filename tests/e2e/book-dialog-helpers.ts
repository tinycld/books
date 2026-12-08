import { expect, type Locator, type Page } from '@playwright/test'
import { pressBooksNav } from './books-nav-helpers'
import { shownTestId } from './shown-test-id'

// The book dialogs of Settings → Books, as a Books admin, in the book Books shows. Every
// helper starts from any Books screen.

// A book's Books settings, `/a/books/<slug>/settings`, and its Books section.
const SETTINGS = /\/a\/books\/[a-z0-9-]+\/settings(\/|$)/
const BOOKS_SECTION = /\/a\/books\/[a-z0-9-]+\/settings\/books$/

// On Settings already, the rail opens the section. A Settings press there would push a
// second Settings screen over the first, and a rail item found on the covered one hides
// before the click lands.
export async function openBooksSection(page: Page): Promise<void> {
    if (!SETTINGS.test(new URL(page.url()).pathname)) {
        await pressBooksNav(page, 'settings')
        await expect(page).toHaveURL(SETTINGS)
    }
    await expect(shownTestId(page, 'books-settings')).toBeVisible()
    await shownTestId(page, 'books-settings-section-books').click()
    await expect(page).toHaveURL(BOOKS_SECTION)
    await expect(shownTestId(page, 'books-book-new')).toBeVisible()
}

// A core SelectInput: the trigger opens a menu; each option is a menu item named by its label.
async function pickSelect(page: Page, testId: string, label: string): Promise<void> {
    const trigger = page.getByTestId(testId)
    await trigger.click()
    const item = page.getByRole('menuitem', { name: label, exact: true })
    await item.click()
    await expect(item).toHaveCount(0)
    await expect(trigger).toContainText(label)
}

// Creates a book through the New book dialog and returns the slug the dialog made from the
// name. With `copyFrom` (a book's name) the new book copies that book's chart of accounts.
// A new book opens on its setup (Q56).
export async function createBookThroughUi(
    page: Page,
    { name, copyFrom }: { name: string; copyFrom?: string }
): Promise<string> {
    await openBooksSection(page)
    await shownTestId(page, 'books-book-new').click()
    const dialog = page.getByTestId('books-book-new-dialog')
    await dialog.getByTestId('books-book-new-name').fill(name)
    const slugField = dialog.getByTestId('books-book-new-slug')
    await expect(slugField).not.toHaveValue('')
    const slug = await slugField.inputValue()
    if (copyFrom !== undefined) {
        await pickSelect(page, 'books-book-new-copy-from', copyFrom)
        await dialog.getByRole('checkbox', { name: 'Chart of accounts' }).click()
    }
    await dialog.getByTestId('books-book-new-submit').click()
    await expect(dialog).toHaveCount(0)
    await expect(page).toHaveURL(new RegExp(`/a/books/${slug}/setup$`))
    return slug
}

// Presses Archive (or Unarchive) on the book's row and confirms.
async function toggleArchive(page: Page, slug: string, label: 'Archive' | 'Unarchive') {
    await openBooksSection(page)
    const action = shownTestId(page, `books-book-archive-${slug}`)
    await expect(action).toHaveText(label)
    await action.click()
    const dialog = page.getByTestId('books-book-archive-dialog')
    await dialog.getByTestId('books-book-archive-submit').click()
    await expect(dialog).toHaveCount(0)
}

export async function archiveBook(page: Page, slug: string): Promise<void> {
    await toggleArchive(page, slug, 'Archive')
    await expect(shownTestId(page, `books-book-archived-${slug}`)).toBeVisible()
}

export async function unarchiveBook(page: Page, slug: string): Promise<void> {
    await toggleArchive(page, slug, 'Unarchive')
    await expect(shownTestId(page, `books-book-archived-${slug}`)).toHaveCount(0)
}

// Presses Delete on the book's row in the Books section or panel shown, and types the
// book's name. Gives the dialog; the caller presses its Delete.
export async function startBookDelete(
    page: Page,
    { slug, name }: { slug: string; name: string }
): Promise<Locator> {
    await shownTestId(page, `books-book-delete-${slug}`).click()
    const dialog = page.getByTestId('books-book-delete-dialog')
    await dialog.getByTestId('books-book-delete-confirm').fill(name)
    return dialog
}

// Deletes an empty book through its Delete dialog, from the Books section or panel shown.
export async function confirmBookDelete(
    page: Page,
    book: { slug: string; name: string }
): Promise<void> {
    const dialog = await startBookDelete(page, book)
    await dialog.getByTestId('books-book-delete-submit').click()
    await expect(dialog).toHaveCount(0)
    await expect(page.getByTestId(`books-book-row-${book.slug}`)).toHaveCount(0)
}

// Deletes an empty book through its Delete dialog in the Books section of the book Books
// shows. Deleting the book Books shows moves Books to another book.
export async function deleteBookThroughUi(
    page: Page,
    book: { slug: string; name: string }
): Promise<void> {
    await openBooksSection(page)
    await confirmBookDelete(page, book)
}
