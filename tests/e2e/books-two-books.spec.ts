import { expect, type Page, test } from '@playwright/test'
import { login, navigateToPackage } from '@tinycld/core/e2e-helpers'
import { CUSTOMER_IDS, CUSTOMERS } from '../../tinycld/books/lib/customer-form-fixture'
import { SECOND_BOOK, SECOND_BOOK_CUSTOMER } from '../../tinycld/books/lib/second-book-fixture'
import { BOOK_SLUG, booksPath, bookUrl, secondBookUrl } from './book-path'
import { pressBooksNav } from './books-nav-helpers'
import {
    customerEntry,
    DESKTOP,
    isPhone,
    openBooks,
    openCustomersList,
    PHONE,
    searchCustomers,
} from './customer-form-helpers'
import { openEntriesList } from './journal-entries-helpers'
import { shownTestId } from './shown-test-id'
import { bookStacks, openSearchHit, switchToBook } from './two-books-helpers'

// Two books stay separate, and moving between them never stacks a second copy of a book.
// The second book is the seeded fixture (lib/second-book-fixture.ts). Phase 3 ledger,
// "Phase 4 needs": P9 not-found; the cross-book search notice; Back from B to A; a pop
// back to a held book lands on its dashboard; the stack never holds two copies of a book.
// The tests create and change no record, so they share the seeded books with parallel specs.

function harborviewName() {
    const row = CUSTOMERS.find(c => c.id === CUSTOMER_IDS.harborview)
    if (!row) throw new Error('no Harborview in the customer fixture')
    return row.display_name
}

// The shown customer list holds `name` exactly `count` times, found by the list's search
// (the list draws a window of rows, so a row may be out of view without a search).
async function expectCustomerCount(page: Page, name: string, count: number) {
    await searchCustomers(page, name)
    await expect(customerEntry(page, name)).toHaveCount(count)
}

// The switch closes the phone's drawer (MobileLayout), so the screen is not under it. A
// wide window has no drawer.
async function expectDrawerClosed(page: Page) {
    if (!isPhone(page)) return
    const panel = page.getByTestId('mobile-drawer-panel')
    await expect
        .poll(async () => {
            const box = await panel.boundingBox()
            return (box?.x ?? 0) + (box?.width ?? 0)
        })
        .toBeLessThanOrEqual(0)
}

// Each book's Customers list holds only its own customers: rows on a wide window, cards
// on a phone.
async function expectSeparateCustomerLists(page: Page) {
    await openCustomersList(page)
    await expectCustomerCount(page, SECOND_BOOK_CUSTOMER.display_name, 0)

    await switchToBook(page, SECOND_BOOK.slug)
    await expect(page).toHaveURL(secondBookUrl('dashboard$'))
    await expectDrawerClosed(page)
    await expect(shownTestId(page, 'dashboard-screen')).toBeVisible()
    await openCustomersList(page)
    await expectCustomerCount(page, SECOND_BOOK_CUSTOMER.display_name, 1)
    await expectCustomerCount(page, harborviewName(), 0)
}

// In the e2e book, on the Journal Entries list, then a search hit into the second book:
// the first book stays held below it on Books' outer stack. The list is a screen above the
// book's dashboard, so a later pop back can show which screen it lands on. Not a Sales
// list: there `/` focuses the list's own search field, and the palette does not open.
async function searchIntoSecondBook(page: Page) {
    await login(page)
    await navigateToPackage(page, 'books')
    await openEntriesList(page)
    await expect(page).toHaveURL(bookUrl('entries$'))
    await openSearchHit(page, SECOND_BOOK_CUSTOMER.display_name)
    await expect(page).toHaveURL(secondBookUrl(`customers/${SECOND_BOOK_CUSTOMER.id}`))
    await expect(bookStacks(page, SECOND_BOOK.slug)).toHaveCount(1)
    await expect(bookStacks(page, BOOK_SLUG)).toHaveCount(1)
}

// The shown book's Settings, its Books section, then the Members button on the row of the
// book `slug`. `bookAt` is the URL pattern of the shown book. A section screen has the
// same section rail as Settings, so the press waits until Settings is the shown screen.
async function openMembersOf(page: Page, bookAt: (rest: string) => RegExp, slug: string) {
    await pressBooksNav(page, 'settings')
    await expect(page).toHaveURL(bookAt('settings$'))
    await shownTestId(page, 'books-settings-section-books').click()
    await expect(page).toHaveURL(bookAt('settings/books$'))
    await shownTestId(page, `books-book-members-${slug}`).click()
}

// Core Settings, its Books → Books panel, then the Members button on the row of the book
// `slug`. The settings rail item exists only at the desktop width.
async function openMembersFromCoreSettings(page: Page, slug: string) {
    await page.getByTestId('nav-settings').click()
    const index = page.getByTestId('settings-index')
    await index.waitFor({ state: 'visible' })
    await index.getByTestId('settings-org-books-books').click()
    await expect(page).toHaveURL(/\/a\/settings\/books\/books$/)
    const panel = shownTestId(page, 'books-settings-panel')
    await panel.getByTestId(`books-book-members-${slug}`).click()
}

test.describe('two books', () => {
    test('each book lists only its own customers', async ({ page }) => {
        await openBooks(page, DESKTOP)
        await expectSeparateCustomerLists(page)
    })

    test('each book lists only its own customers on a phone', async ({ page }) => {
        await openBooks(page, PHONE)
        await expectSeparateCustomerLists(page)
    })

    test("another book's record id is not found in this book", async ({ page }) => {
        await login(page)
        await navigateToPackage(page, 'books')
        // The test is about the URL: the second book's customer id in the e2e book's path.
        await page.goto(booksPath(`customers/${SECOND_BOOK_CUSTOMER.id}`))
        await expect(shownTestId(page, 'customer-not-found')).toBeVisible()
        await expect(page.getByText(SECOND_BOOK_CUSTOMER.display_name)).toHaveCount(0)
    })

    test('a search hit in the other book opens there and says so; Back returns', async ({
        page,
    }) => {
        await searchIntoSecondBook(page)
        const notices = page.getByTestId('toast-card').filter({ hasText: /Opened in / })
        await expect(notices.filter({ hasText: `Opened in ${SECOND_BOOK.name}` })).toBeVisible()

        await page.goBack()
        await expect(page).toHaveURL(bookUrl('entries$'))
        await expect(shownTestId(page, 'entries-screen')).toBeVisible()
        const switcher = page.getByTestId('books-book-switcher').filter({ visible: true })
        await expect(switcher).toBeVisible()
        await expect(switcher).not.toContainText(SECOND_BOOK.name)
        await expect(bookStacks(page, BOOK_SLUG)).toHaveCount(1)
        await expect(bookStacks(page, SECOND_BOOK.slug)).toHaveCount(0)
        // The move back is not a search hit, so it says nothing about the book.
        await expect(notices.filter({ hasNotText: SECOND_BOOK.name })).toHaveCount(0)
    })

    test('the switcher back to a held book pops to its dashboard', async ({ page }) => {
        await searchIntoSecondBook(page)

        await switchToBook(page, BOOK_SLUG)
        await expect(page).toHaveURL(bookUrl('dashboard$'))
        await expect(shownTestId(page, 'dashboard-screen')).toBeVisible()
        await expect(shownTestId(page, 'entries-screen')).toHaveCount(0)
        await expect(bookStacks(page, BOOK_SLUG)).toHaveCount(1)
        await expect(bookStacks(page, SECOND_BOOK.slug)).toHaveCount(0)
    })

    test('Members of another book keeps one copy of each book', async ({ page }) => {
        await login(page)
        await navigateToPackage(page, 'books')

        await openMembersOf(page, bookUrl, SECOND_BOOK.slug)
        await expect(page).toHaveURL(secondBookUrl('settings/access$'))
        await expect(bookStacks(page, SECOND_BOOK.slug)).toHaveCount(1)

        await openMembersOf(page, secondBookUrl, BOOK_SLUG)
        await expect(page).toHaveURL(bookUrl('settings/access$'))
        await expect(bookStacks(page, BOOK_SLUG)).toHaveCount(1)
        await expect(bookStacks(page, SECOND_BOOK.slug)).toHaveCount(0)

        // Members of the book on screen stays in that book's own stack.
        await openMembersOf(page, bookUrl, BOOK_SLUG)
        await expect(page).toHaveURL(bookUrl('settings/access$'))
        await expect(bookStacks(page, BOOK_SLUG)).toHaveCount(1)
    })

    // The stack is [main, second] after the search hit, so Members of main pops back to the
    // held main and opens Access there.
    test('Members of a held book pops back to it', async ({ page }) => {
        await searchIntoSecondBook(page)

        await openMembersOf(page, secondBookUrl, BOOK_SLUG)
        await expect(page).toHaveURL(bookUrl('settings/access$'))
        await expect(bookStacks(page, BOOK_SLUG)).toHaveCount(1)
        await expect(bookStacks(page, SECOND_BOOK.slug)).toHaveCount(0)

        // Back from Access shows the held book's dashboard, the screen the router built
        // under Access, and still holds one copy of each book.
        await page.goBack()
        await expect(page).toHaveURL(bookUrl('dashboard$'))
        await expect(shownTestId(page, 'dashboard-screen')).toBeVisible()
        await expect(shownTestId(page, 'books-settings-access')).toHaveCount(0)
        await expect(bookStacks(page, BOOK_SLUG)).toHaveCount(1)
        await expect(bookStacks(page, SECOND_BOOK.slug)).toHaveCount(0)
    })

    // Core Settings is another package tab. The Books stack stays mounted under it, so
    // Members of main, which that stack holds below `second`, must pop back to it.
    test('Members from core Settings of a book the Books stack holds keeps one copy', async ({
        page,
    }) => {
        await searchIntoSecondBook(page)

        await openMembersFromCoreSettings(page, BOOK_SLUG)
        await expect(page).toHaveURL(bookUrl('settings/access$'))
        await expect(bookStacks(page, BOOK_SLUG)).toHaveCount(1)
        await expect(bookStacks(page, SECOND_BOOK.slug)).toHaveCount(0)
    })

    // The stack is [main]. Members of main, the book on top of that stack, reuses that copy;
    // Members of `second`, which the stack does not hold, adds one copy of it above main.
    test('Members from core Settings of the top book or a new book keeps one copy', async ({
        page,
    }) => {
        await login(page)
        await navigateToPackage(page, 'books')
        await expect(page).toHaveURL(bookUrl('dashboard$'))

        await openMembersFromCoreSettings(page, BOOK_SLUG)
        await expect(page).toHaveURL(bookUrl('settings/access$'))
        await expect(bookStacks(page, BOOK_SLUG)).toHaveCount(1)
        await expect(bookStacks(page, SECOND_BOOK.slug)).toHaveCount(0)

        await openMembersFromCoreSettings(page, SECOND_BOOK.slug)
        await expect(page).toHaveURL(secondBookUrl('settings/access$'))
        await expect(bookStacks(page, SECOND_BOOK.slug)).toHaveCount(1)
        await expect(bookStacks(page, BOOK_SLUG)).toHaveCount(1)
    })
})
