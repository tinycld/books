import { expect, type Locator, type Page } from '@playwright/test'
import { login, navigateToPackage, test } from '@tinycld/core/e2e-helpers'
import { COMPANY_SETTINGS } from '../../tinycld/books/lib/books-settings-fixture'
import { SECOND_BOOK } from '../../tinycld/books/lib/second-book-fixture'
import {
    archiveBook,
    confirmBookDelete,
    createBookThroughUi,
    deleteBookThroughUi,
    openBooksSection,
    startBookDelete,
    unarchiveBook,
} from './book-dialog-helpers'
import { BOOK_SLUG, bookUrl, SECOND_SLUG } from './book-path'
import { accessRow, userIdOf } from './books-access-helpers'
import { pressBooksNav } from './books-nav-helpers'
import { shownTestId } from './shown-test-id'
import { runStamp } from './superuser-seed'
import { bookStacks, switchToBook } from './two-books-helpers'

// A book's life as the seeded owner (a Books admin), on a desktop window: create, set up,
// archive, unarchive, delete, and the core Settings book picker. The book screens and the
// dialogs are the same code at every width, so a phone run would repeat it.
//
// A book that a test creates changes what other specs see (the switcher, the core Settings
// picker, search meta). These tests run in their own one-worker project after the `books`
// project (playwright.config.ts). Books are named with runStamp(), so the slugs are unique,
// and each test deletes the books it made. A book whose setup is done holds its chart and a
// retained-earnings account, but no record, so it is empty and its delete takes the chart.

const DESKTOP = { width: 1280, height: 800 }

test.use({ viewport: DESKTOP })

type MadeBook = { slug: string; name: string }

async function openBooks(page: Page) {
    await login(page)
    await navigateToPackage(page, 'books')
}

// Deletes each book the test made from the main book's settings. It starts by opening
// Books, so it works from wherever a failed test stopped.
async function removeBooks(page: Page, books: readonly MadeBook[]) {
    await navigateToPackage(page, 'books')
    for (const book of books) {
        await switchToBook(page, BOOK_SLUG)
        await deleteBookThroughUi(page, book)
    }
}

// Finishes the setup of the book on screen from its last part.
async function finishSetup(page: Page) {
    await page.getByTestId('setup-continue').click()
    await expect(page.getByTestId('books-setup-done')).toBeVisible()
}

// Walks the setup of the book on screen to its fourth part, without a save: the wizard
// writes nothing until its last part.
async function walkSetupToLastPart(page: Page, businessName: string) {
    const partLabel = page.getByTestId('books-setup-part-label')
    const next = page.getByTestId('setup-continue')
    await expect(partLabel).toHaveText('Part 1 of 4')
    await page.getByTestId('books-setup-business-name').fill(businessName)
    await next.click()
    await expect(partLabel).toHaveText('Part 2 of 4')
    await page.getByTestId('books-setup-ownership-corporation').click()
    await next.click()
    await expect(partLabel).toHaveText('Part 3 of 4')
    await page.getByTestId('books-setup-costing-fifo').click()
    await next.click()
    await expect(partLabel).toHaveText('Part 4 of 4')
}

function customersNewButton(page: Page) {
    return shownTestId(page, 'customer-new-header')
}

// Core Settings → Books: the panel that lists every book, outside Books.
async function openCoreBooksPanel(page: Page) {
    await page.getByTestId('nav-settings').click()
    const index = page.getByTestId('settings-index')
    await index.waitFor({ state: 'visible' })
    await index.getByTestId('settings-org-books-books').click()
    await expect(page).toHaveURL(/\/a\/settings\/books\/books$/)
    await expect(shownTestId(page, 'books-settings-panel')).toBeVisible()
}

// Back in Books, the deleted book left no copy on Books' outer stack, and Books shows the
// main book's dashboard (the oldest book, as the last book is gone).
async function expectBooksLeftDeletedBook(page: Page, slug: string) {
    await expect(page).toHaveURL(bookUrl('dashboard$'))
    await expect(shownTestId(page, 'dashboard-screen')).toBeVisible()
    await expect(bookStacks(page, slug)).toHaveCount(0)
}

async function openCustomers(page: Page) {
    await pressBooksNav(page, 'lists')
    await shownTestId(page, 'books-list-card-customers').click()
    await expect(shownTestId(page, 'customers-title')).toHaveText('Customers')
}

test('a new book opens on its setup, takes the starter chart, and deletes when set up', async ({
    page,
}) => {
    const stamp = runStamp()
    const made: MadeBook[] = []
    await openBooks(page)
    try {
        const book: MadeBook = { name: `Lifecycle ${stamp}`, slug: '' }
        book.slug = await createBookThroughUi(page, { name: book.name })
        made.push(book)
        // A new book starts on the first part of its setup, with no business name.
        await expect(page.getByTestId('books-setup-part-label')).toHaveText('Part 1 of 4')
        await expect(page.getByTestId('books-setup-business-name')).toHaveValue('')
        await walkSetupToLastPart(page, `Lifecycle Co. ${stamp}`)
        // The chart is empty, so the last part offers the starter chart.
        await expect(page.getByTestId('books-setup-chart-preview')).toBeVisible()
        await expect(page.getByTestId('books-setup-populated')).toHaveCount(0)
        await finishSetup(page)

        // The starter chart and the retained-earnings account are not records: the book is
        // still empty, so it deletes.
        await removeBooks(page, made.splice(0))
    } finally {
        await removeBooks(page, made)
    }
})

test('a book copied from another skips the starter chart, and deletes when set up', async ({
    page,
}) => {
    const stamp = runStamp()
    const made: MadeBook[] = []
    await openBooks(page)
    try {
        await openBooksSection(page)
        const mainName = await shownTestId(page, `books-book-name-${BOOK_SLUG}`).innerText()
        const copy: MadeBook = { name: `Lifecycle copy ${stamp}`, slug: '' }
        copy.slug = await createBookThroughUi(page, { name: copy.name, copyFrom: mainName })
        made.push(copy)
        await walkSetupToLastPart(page, `Lifecycle Copy Co. ${stamp}`)
        // The copied chart replaces the starter chart part.
        await expect(page.getByTestId('books-setup-populated')).toBeVisible()
        await expect(page.getByTestId('books-setup-populated')).toContainText(
            'This book already has'
        )
        await expect(page.getByTestId('books-setup-chart-preview')).toHaveCount(0)
        await finishSetup(page)

        // No record uses the copied chart, so the book is empty and deletes.
        await removeBooks(page, made.splice(0))
    } finally {
        await removeBooks(page, made)
    }
})

// Phase 3's P15/P16: in an archived book the Books admin keeps the Books section (to
// unarchive), and the book's admin keeps Access and sets member roles there. The role is set
// on `freshMember`, a member of this test only.
test('archive makes a book read-only at once, and unarchive gives writing back', async ({
    page,
    freshMember,
}) => {
    const stamp = runStamp()
    const made: MadeBook[] = []
    await openBooks(page)
    try {
        const book = { name: `Archive ${stamp}`, slug: '' }
        book.slug = await createBookThroughUi(page, { name: book.name })
        made.push(book)

        await openCustomers(page)
        await expect(customersNewButton(page)).toBeVisible()

        await archiveBook(page, book.slug)
        // No reload: the book row's archived flag caps the level at once.
        await openCustomers(page)
        await expect(customersNewButton(page)).toHaveCount(0)

        // The switcher lists the book under Archived.
        await shownTestId(page, 'books-book-switcher').click()
        const archivedGroup = page.getByTestId('books-book-switcher-archived')
        await expect(archivedGroup).toBeVisible()
        await expect(
            page.getByTestId(`books-book-switcher-item-${book.slug}`).filter({ visible: true })
        ).toContainText(book.name)
        await page.keyboard.press('Escape')
        await expect(archivedGroup).toBeHidden()

        // The book's admin still has Access and sets a member's role in this book.
        await pressBooksNav(page, 'settings')
        await shownTestId(page, 'books-settings-section-access').click()
        await expect(page).toHaveURL(new RegExp(`/a/books/${book.slug}/settings/access$`))
        const row = accessRow(page, freshMember.user.email)
        await expect(row).toBeVisible()
        const userId = await userIdOf(row)
        const source = shownTestId(page, `books-settings-access-source-${userId}`)
        await expect(source).toHaveText('Book default')
        await shownTestId(page, `books-settings-access-book-role-${userId}`).click()
        await shownTestId(page, `books-settings-access-book-role-${userId}-read_only`).click()
        await expect(source).toHaveText('Role in this book')

        await unarchiveBook(page, book.slug)
        await openCustomers(page)
        await expect(customersNewButton(page)).toBeVisible()
    } finally {
        // The member row goes with the book (the relation cascades).
        await removeBooks(page, made)
    }
})

// Core Settings has no book in its URL: its Books panel shows a picker, labels an archived
// book, and a pick remounts the panel in the picked book.
test('core Settings picks a book: archived label, and a pick shows that book', async ({ page }) => {
    const stamp = runStamp()
    const made: MadeBook[] = []
    await openBooks(page)
    try {
        await openBooksSection(page)
        const mainName = await shownTestId(page, `books-book-name-${BOOK_SLUG}`).innerText()

        const book = { name: `Picker ${stamp}`, slug: '' }
        book.slug = await createBookThroughUi(page, { name: book.name })
        made.push(book)
        await archiveBook(page, book.slug)

        await page.getByTestId('nav-settings').click()
        const index = page.getByTestId('settings-index')
        await index.waitFor({ state: 'visible' })
        await index.getByTestId('settings-org-books-company').click()
        await expect(page).toHaveURL(/\/a\/settings\/books\/company$/)
        // The picker sits above the panel: a pick remounts the panel under it.
        const picker = shownTestId(page, 'books-settings-book-picker')
        const businessName = shownTestId(page, 'books-settings-panel').getByTestId(
            'books-settings-company-business-name'
        )

        await picker.click()
        await expect(
            page.getByRole('menuitem', { name: `${book.name} (archived)`, exact: true })
        ).toBeVisible()
        await page.getByRole('menuitem', { name: SECOND_BOOK.name, exact: true }).click()
        await expect(picker).toContainText(SECOND_BOOK.name)
        await expect(businessName).toHaveValue(SECOND_BOOK.business_name)

        await picker.click()
        await page.getByRole('menuitem', { name: mainName, exact: true }).click()
        await expect(picker).toContainText(mainName)
        await expect(businessName).toHaveValue(COMPANY_SETTINGS.business_name)

        // The archived book's panel is read-only: no business name field.
        await picker.click()
        await page.getByRole('menuitem', { name: `${book.name} (archived)`, exact: true }).click()
        await expect(picker).toContainText(`${book.name} (archived)`)
        await expect(businessName).toHaveCount(0)
    } finally {
        await removeBooks(page, made)
    }
})

test('the Books section links its help', async ({ page }) => {
    await openBooks(page)
    await openBooksSection(page)
    // Scoped to the section: core Settings can show more than one help icon.
    await shownTestId(page, 'books-books').getByRole('button', { name: 'Open help' }).click()
    await expect(page.getByText('Books for more than one company', { exact: true })).toBeVisible()
})

// The seeded second book holds a customer, so the server refuses its delete.
test('a book with records cannot be deleted; the dialog says why', async ({ page }) => {
    await openBooks(page)
    await openBooksSection(page)
    const dialog = await startBookDelete(page, { slug: SECOND_SLUG, name: SECOND_BOOK.name })
    await dialog.getByTestId('books-book-delete-submit').click()
    await expect(dialog.getByTestId('books-book-delete-errors')).toContainText(
        'Only an empty book can be deleted.'
    )
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    await expect(dialog).toHaveCount(0)
    await expect(shownTestId(page, `books-book-row-${SECOND_SLUG}`)).toBeVisible()
})

test('deleting the book on screen moves to another book', async ({ page }) => {
    const stamp = runStamp()
    const made: MadeBook[] = []
    await openBooks(page)
    try {
        const book: MadeBook = { name: `Delete ${stamp}`, slug: '' }
        book.slug = await createBookThroughUi(page, { name: book.name })
        made.push(book)

        await deleteBookThroughUi(page, book)
        made.splice(0)
        await expectBooksLeftDeletedBook(page, book.slug)
        await shownTestId(page, 'books-book-switcher').click()
        await expect(
            page.getByTestId(`books-book-switcher-item-${SECOND_SLUG}`).filter({ visible: true })
        ).toBeVisible()
        await expect(page.getByTestId(`books-book-switcher-item-${book.slug}`)).toHaveCount(0)
        await page.keyboard.press('Escape')

        // Back never shows a screen of the deleted book.
        await page.goBack()
        await expect(page).not.toHaveURL(new RegExp(`/a/books/${book.slug}(/|$)`))
        await expect(bookStacks(page, book.slug)).toHaveCount(0)
    } finally {
        await removeBooks(page, made)
    }
})

// Presses Delete in the dialog with the DELETE request held: it returns once the request is
// held. Reads pass. `release` sends it on; `deleted` is its response.
async function submitHeldDelete(page: Page, dialog: Locator) {
    let release = () => {}
    const gate = new Promise<void>(resolve => {
        release = resolve
    })
    let held = () => {}
    const isHeld = new Promise<void>(resolve => {
        held = resolve
    })
    await page.route('**/api/collections/books_books/records/*', async route => {
        if (route.request().method() !== 'DELETE') return route.fallback()
        held()
        await gate
        await route.fallback()
    })
    const deleted = page.waitForResponse(
        r => r.request().method() === 'DELETE' && r.url().includes('/books_books/records/')
    )
    await dialog.getByTestId('books-book-delete-submit').click()
    await isHeld
    return { release, deleted }
}

// The person goes Back inside the book while its delete is sent: the dialog's screen is no
// longer focused, so the dialog does not move, but the book's layout is still shown. When
// the delete is done, the layout goes to another book.
test('Back inside the book while its delete is in flight lands on another book', async ({
    page,
}) => {
    const stamp = runStamp()
    const made: MadeBook[] = []
    await openBooks(page)
    try {
        const book: MadeBook = { name: `Back ${stamp}`, slug: '' }
        book.slug = await createBookThroughUi(page, { name: book.name })
        made.push(book)
        await openBooksSection(page)
        const dialog = await startBookDelete(page, book)
        const { release, deleted } = await submitHeldDelete(page, dialog)

        // On a wide window the section replaced Settings, so Back shows the book's setup.
        await page.goBack()
        await expect(page).toHaveURL(new RegExp(`/a/books/${book.slug}/setup$`))
        release()
        expect((await deleted).ok()).toBe(true)
        made.splice(0)
        await expect(dialog).toHaveCount(0)
        await expectBooksLeftDeletedBook(page, book.slug)
    } finally {
        await page.unrouteAll({ behavior: 'wait' })
        await removeBooks(page, made)
    }
})

// D6 and N11: the person leaves Books while the delete of the book on screen is sent. The
// delete still goes through, the person stays where they went, and Books holds no screen of
// the deleted book when they come back. The pending dialog covers the rail, so the person
// leaves with the browser's Back, to core Settings, which they opened before.
test('leaving Books while a delete is in flight does not hold the deleted book', async ({
    page,
}) => {
    const stamp = runStamp()
    const made: MadeBook[] = []
    await openBooks(page)
    try {
        const book: MadeBook = { name: `Leave ${stamp}`, slug: '' }
        book.slug = await createBookThroughUi(page, { name: book.name })
        made.push(book)
        await openBooksSection(page)
        await navigateToPackage(page, 'settings')
        await expect(page).toHaveURL(/\/a\/settings$/)
        await navigateToPackage(page, 'books')
        await expect(page).toHaveURL(new RegExp(`/a/books/${book.slug}/settings/books$`))
        const dialog = await startBookDelete(page, book)

        // The DELETE is held until the person is on core Settings.
        const { release, deleted } = await submitHeldDelete(page, dialog)

        await page.goBack()
        await expect(page).toHaveURL(/\/a\/settings$/)

        // The dialog is a modal above every screen: it closes when the delete is done, and
        // the person is still on Settings.
        release()
        expect((await deleted).ok()).toBe(true)
        made.splice(0)
        await expect(dialog).toHaveCount(0)
        await expect(page).toHaveURL(/\/a\/settings$/)
        await openCoreBooksPanel(page)
        await expect(page.getByTestId(`books-book-row-${book.slug}`)).toHaveCount(0)

        await navigateToPackage(page, 'books')
        await expectBooksLeftDeletedBook(page, book.slug)
    } finally {
        await page.unrouteAll({ behavior: 'wait' })
        await removeBooks(page, made)
    }
})

// Core Settings deletes a book that Books' outer stack still holds (the person was in it).
// Back in Books, no screen of that book is left.
test('deleting from core Settings the book that Books holds lands on another book', async ({
    page,
}) => {
    const stamp = runStamp()
    const made: MadeBook[] = []
    await openBooks(page)
    try {
        const book: MadeBook = { name: `Held ${stamp}`, slug: '' }
        book.slug = await createBookThroughUi(page, { name: book.name })
        made.push(book)
        await expect(bookStacks(page, book.slug)).toHaveCount(1)

        await openCoreBooksPanel(page)
        await confirmBookDelete(page, book)
        made.splice(0)
        await expect(page).toHaveURL(/\/a\/settings\/books\/books$/)

        await navigateToPackage(page, 'books')
        await expectBooksLeftDeletedBook(page, book.slug)
    } finally {
        await removeBooks(page, made)
    }
})
