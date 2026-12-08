import { expect, type Page } from '@playwright/test'
import { login, navigateToPackage, test } from '@tinycld/core/e2e-helpers'
import { COMPANY_SETTINGS } from '../../tinycld/books/lib/books-settings-fixture'
import { SECOND_BOOK } from '../../tinycld/books/lib/second-book-fixture'
import {
    archiveBook,
    createBookThroughUi,
    deleteBookThroughUi,
    openBooksSection,
    unarchiveBook,
} from './book-dialog-helpers'
import { BOOK_SLUG } from './book-path'
import { accessRow, userIdOf } from './books-access-helpers'
import { pressBooksNav } from './books-nav-helpers'
import { shownTestId } from './shown-test-id'
import { runStamp } from './superuser-seed'
import { switchToBook } from './two-books-helpers'

// A book's life as the seeded owner (a Books admin), on a desktop window: create, set up,
// archive, unarchive, delete, and the core Settings book picker. The book screens and the
// dialogs are the same code at every width, so a phone run would repeat it.
//
// A book that a test creates changes what other specs see (the switcher, the core Settings
// picker, search meta). These tests run in their own one-worker project after the `books`
// project (playwright.config.ts). Books are named with runStamp(), so the slugs are unique,
// and each test deletes the books it made. Delete takes only an empty book, so a test that
// adds an account deletes it first.

const DESKTOP = { width: 1280, height: 800 }

test.use({ viewport: DESKTOP })

type MadeBook = { slug: string; name: string; account?: string }

async function openBooks(page: Page) {
    await login(page)
    await navigateToPackage(page, 'books')
}

function accountRow(page: Page, name: string) {
    return page.locator('[data-testid^="account-row-"]:visible').filter({ hasText: name })
}

// In a book with no accounts: the chart's empty state carries the New account button.
async function addFirstAccount(page: Page, name: string) {
    await pressBooksNav(page, 'accounts')
    await shownTestId(page, 'accounts-empty').getByRole('button', { name: 'New account' }).click()
    const panel = page.getByTestId('account-panel')
    await expect(panel).toBeVisible()
    await page.getByLabel('Account name').fill(name)
    await panel.getByTestId('account-type').click()
    await page.getByRole('menuitem', { name: 'Expense', exact: true }).click()
    await panel.getByTestId('account-detail-type').click()
    await page.getByRole('menuitem', { name: 'Office and general', exact: true }).click()
    await panel.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(accountRow(page, name)).toBeVisible()
}

async function deleteAccount(page: Page, name: string) {
    await pressBooksNav(page, 'accounts')
    await accountRow(page, name).locator('[data-testid^="account-menu-"]').click()
    await page.getByRole('menuitem', { name: 'Delete', exact: true }).click()
    await page.getByRole('button', { name: 'Delete', exact: true }).click()
    await expect(accountRow(page, name)).toHaveCount(0)
}

// Deletes each book the test made, its account first, from the main book's settings. It
// starts by opening Books, so it works from wherever a failed test stopped.
async function removeBooks(page: Page, books: readonly MadeBook[]) {
    await navigateToPackage(page, 'books')
    for (const book of books) {
        if (book.account) {
            await switchToBook(page, book.slug)
            await deleteAccount(page, book.account)
        }
        await switchToBook(page, BOOK_SLUG)
        await deleteBookThroughUi(page, book)
    }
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

async function openCustomers(page: Page) {
    await pressBooksNav(page, 'lists')
    await shownTestId(page, 'books-list-card-customers').click()
    await expect(shownTestId(page, 'customers-title')).toHaveText('Customers')
}

test('a new book opens on its setup; a book copied from another skips the starter chart', async ({
    page,
}) => {
    const stamp = runStamp()
    const made: MadeBook[] = []
    await openBooks(page)
    try {
        const account = `Lifecycle cost ${stamp}`
        const blank: MadeBook = { name: `Lifecycle ${stamp}`, slug: '' }
        blank.slug = await createBookThroughUi(page, { name: blank.name })
        made.push(blank)
        // A new book starts on the first part of its setup, with no business name.
        await expect(page.getByTestId('books-setup-part-label')).toHaveText('Part 1 of 4')
        await expect(page.getByTestId('books-setup-business-name')).toHaveValue('')
        await walkSetupToLastPart(page, `Lifecycle Co. ${stamp}`)
        // The chart is empty, so the last part offers the starter chart.
        await expect(page.getByTestId('books-setup-chart-preview')).toBeVisible()
        await expect(page.getByTestId('books-setup-populated')).toHaveCount(0)

        // One account of its own, so the copy below has a chart to bring.
        await addFirstAccount(page, account)
        blank.account = account

        const copy: MadeBook = { name: `Lifecycle copy ${stamp}`, slug: '' }
        copy.slug = await createBookThroughUi(page, { name: copy.name, copyFrom: blank.name })
        // The copy holds the copied account from its creation.
        copy.account = account
        made.push(copy)
        await walkSetupToLastPart(page, `Lifecycle Copy Co. ${stamp}`)
        // The copied chart replaces the starter chart part.
        await expect(page.getByTestId('books-setup-populated')).toBeVisible()
        await expect(page.getByTestId('books-setup-populated')).toContainText(
            'This book already has 1 account.'
        )
        await expect(page.getByTestId('books-setup-chart-preview')).toHaveCount(0)
    } finally {
        await removeBooks(page, [...made].reverse())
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
