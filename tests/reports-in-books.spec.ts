// The reports of a book, inside Books: the list, core's report view on the routes of Books, and who reads which rows.
// Each test makes a book of its own, so that its figures are those of its own entries. The app has no screen that makes
// an entry, so the entries are posted by a client in Node (`helpers/elsewhere.ts`)
import type { Route } from '@playwright/test'
import { expect, loginAs, navigateToPackage, PHONE, test } from '@tinycld/core/e2e-helpers'
import { accessRow, bookPath, openSettingsSection, shown, switchToBook } from './helpers/book'
import { uniqueName } from './helpers/chart'
import {
    makeBook,
    openReport,
    openReportList,
    seedReport,
    sidewaysScrollers,
    startBook,
} from './helpers/report'

type Page = Parameters<typeof loginAs>[0]

const table = (page: Page) => shown(page, 'report-table')

/** From the chart of any screen of the book: the level of the person in the shown book. */
async function giveRole(page: Page, email: string, role: 'read_only') {
    await openSettingsSection(page, 'access')
    const { userId } = await accessRow(page, email)
    await shown(page, `books-settings-access-book-role-${userId}`).click()
    await page.getByTestId(`books-settings-access-book-role-${userId}-${role}`).click()
    await expect(shown(page, `books-settings-access-chip-${userId}`)).toHaveText('Read-only')
    return userId
}

/** A new report of the monthly debit of each account, saved from the builder. */
async function saveDebitReport(page: Page, title: string) {
    await openReportList(page)
    await shown(page, 'books-reports-new').click()
    await page.getByTestId('books-reports-new-source-books.account_balances').click()
    await expect(shown(page, 'report-builder')).toBeVisible()
    await addColumn(page, ['account', 'name'])
    await addColumn(page, ['debit_total'])
    // The builder starts with the column Book, so the debit total is the third one
    await page.getByTestId('report-builder-column-2-aggregate').click()
    await page.getByTestId('report-builder-column-2-aggregate-sum').click()
    await page.getByTestId('report-builder-title').fill(title)
    await page.getByTestId('report-builder-save').click()
    await expect(page.getByTestId('report-builder')).toBeHidden()
    await expect(shown(page, 'report-title')).toHaveText(title)
}

async function addColumn(page: Page, keys: string[]) {
    await page.getByTestId('report-builder-add-column').click()
    const picker = page.getByTestId('report-builder-picker')
    for (const key of keys.slice(0, -1)) {
        await picker.getByTestId(`report-builder-pick-link-${key}`).click()
    }
    await picker.getByTestId(`report-builder-pick-field-${keys.at(-1)}`).click()
    await expect(picker).toBeHidden()
}

/** Shares the report on screen with one person, as a viewer. */
async function share(page: Page, person: { id: string; email: string }) {
    await page.getByTestId('report-share-open').click()
    const dialog = page.getByTestId('report-share-dialog')
    // The search reads names, and each new member has this one
    await dialog.getByTestId('report-share-search').fill('New User')
    await dialog.getByTestId(`report-share-candidate-${person.id}`).click()
    // A person with a share is no candidate
    await expect(dialog.getByTestId(`report-share-candidate-${person.id}`)).toHaveCount(0)
    await page.getByTestId('report-share-done').click()
    await expect(dialog).toHaveCount(0)
}

test('the list of a book has the General Ledger and the Balance Sheet, which run on the book', async ({
    page,
    server,
}) => {
    const book = await startBook(page, server, 1_234)
    await openReportList(page)
    await expect(shown(page, 'books-reports-group-overview')).toContainText('Balance Sheet')
    await expect(shown(page, 'books-reports-group-accounting')).toContainText('General Ledger')
    // The one of books shows that the list is up to date
    const ours = uniqueName('Of books')
    const theirs = uniqueName('Of another package')
    await seedReport(server, theirs, 'elsewhere.rows')
    await seedReport(server, ours, 'books.accounts')
    await expect(shown(page, 'books-reports-group-saved')).toContainText(ours)
    await expect(shown(page, 'books-reports')).not.toContainText(theirs)
    // A group title is below the title of the page
    await expect(page.getByRole('heading', { name: 'Overview', level: 2 })).toBeVisible()

    await openReport(page, 'General Ledger')
    // the address is the subject: the report is on a route of the book
    await expect(page).toHaveURL(bookPath('reports/[0-9A-HJKMNP-TV-Z]{26}(\\?.*)?', book.slug))
    await expect(table(page)).toContainText(book.memo)
    await expect(table(page)).toContainText('$12.34')
    await expect(shown(page, 'books-nav-reports')).toBeVisible()

    // The lines are too many for a live report: Refresh reads them again
    const later = uniqueName('Later')
    await book.post(100, later)
    await expect(shown(page, 'report-manual-band')).toBeVisible()
    await page.keyboard.press('r')
    await expect(table(page)).toContainText(later)

    await shown(page, 'report-back').click()
    await expect(shown(page, 'books-reports')).toBeVisible()
    await openReport(page, 'Balance Sheet')
    await expect(table(page)).toContainText(book.bank)
    await expect(table(page)).toContainText('$13.34')
    await book.post(100)
    await expect(shown(page, 'report-manual-band')).toBeVisible()
    await page.keyboard.press('r')
    await expect(table(page)).toContainText('$14.34')

    // What the help says of an opened account and of the days
    await table(page).getByRole('button', { name: book.bank }).click()
    await expect(table(page)).toContainText('Balance before')
    await expect(table(page)).toContainText(book.memo)
    await shown(page, 'report-screen')
        .getByRole('button', { name: /^As of:/ })
        .click()
    const presets = page.getByRole('radiogroup', { name: 'As of' })
    for (const name of ['Today', 'End of last month', 'End of last fiscal year', 'Custom']) {
        await expect(presets.getByRole('radio', { name, exact: true })).toBeVisible()
    }
})

test('the list shows that it loads, and offers Retry when the sources do not come', async ({
    page,
    server,
}) => {
    await startBook(page, server, 1_234)
    const held: Route[] = []
    await page.route('**/api/core/reports/sources', route => {
        held.push(route)
    })
    await shown(page, 'books-nav-reports').click()
    await expect(shown(page, 'books-reports-loading')).toBeVisible()
    await expect(page.getByTestId('books-reports-new')).toHaveCount(0)
    await expect(page.getByTestId('books-reports-empty')).toHaveCount(0)

    await expect.poll(() => held.length).toBe(1)
    await held[0]?.fulfill({ status: 403, json: { message: 'Refused' } })
    await expect(shown(page, 'books-reports-error')).toContainText('Could not load the reports')
    await expect(page.getByTestId('books-reports-loading')).toHaveCount(0)
    await expect(page.getByTestId('books-reports-new')).toHaveCount(0)
    await expect(page.getByTestId('books-reports-empty')).toHaveCount(0)

    await page.unroute('**/api/core/reports/sources')
    await shown(page, 'books-reports-error').getByRole('button', { name: 'Retry' }).click()
    await expect(shown(page, 'books-reports-new')).toBeVisible()
    await expect(page.getByTestId('books-reports-error')).toHaveCount(0)
    await expect(shown(page, 'books-reports-group-accounting')).toContainText('General Ledger')
})

test('on a phone the list opens from the menu, and each report fits', async ({ page, server }) => {
    const book = await startBook(page, server, 1_234)
    await page.setViewportSize(PHONE)
    await shown(page, 'books-open-sidebar').click()
    await openReportList(page)
    expect(await sidewaysScrollers(page)).toEqual([])

    // A choice of a new report is high enough for a finger
    await shown(page, 'books-reports-new').click()
    const choice = page.getByTestId('books-reports-new-source-books.accounts')
    await expect(choice).toBeVisible()
    expect((await choice.boundingBox())?.height).toBeGreaterThanOrEqual(44)
    await page.keyboard.press('Escape')

    await openReport(page, 'General Ledger')
    await expect(table(page)).toContainText(book.memo)
    expect(await sidewaysScrollers(page)).toEqual([])

    await shown(page, 'report-back').click()
    await openReport(page, 'Balance Sheet')
    await expect(table(page)).toContainText(book.bank)
    expect(await sidewaysScrollers(page)).toEqual([])
})

test("core's hub lists no report of Books, and a core link of one opens in the book", async ({
    page,
    server,
}) => {
    const book = await startBook(page, server, 1_234)
    await openReportList(page)
    await openReport(page, 'General Ledger')
    const id = new URL(page.url()).pathname.split('/').pop()

    // full load: no link of the app leads to the hub of core; a typed or saved address does
    await page.goto('/a/reports')
    await expect(page.getByTestId('reports-hub')).toBeVisible()
    await expect(
        page
            .locator('[data-testid^="reports-hub-row-"]')
            .or(page.getByTestId('reports-hub-empty'))
            .first()
    ).toBeVisible()
    await expect(page.getByTestId('reports-hub').getByText('General Ledger')).toHaveCount(0)

    // full load: a copied share link is an address of core
    await page.goto(`/a/reports/${id}`)
    await expect(shown(page, 'report-title')).toHaveText('General Ledger')
    // the address is the subject: the report moved to the route of the book
    await expect(page).toHaveURL(bookPath(`reports/${id}(\\?.*)?`, book.slug))
    await expect(table(page)).toContainText(book.memo)
})

test('a switch of the book runs the report on the new book, and Back on the old one', async ({
    page,
    server,
}) => {
    const first = await startBook(page, server, 1_234)
    const second = await makeBook(page, server, 5_000)
    await switchToBook(page, first.slug)
    await openReportList(page)
    await openReport(page, 'General Ledger')
    await expect(table(page)).toContainText(first.memo)

    await switchToBook(page, second.slug)
    await openReportList(page)
    await openReport(page, 'General Ledger')
    await expect(table(page)).toContainText(second.memo)
    await expect(table(page)).not.toContainText(first.memo)

    // Back through the list and the dashboard of the second book, to the report of the first one
    await shown(page, 'report-back').click()
    await expect(shown(page, 'books-reports')).toBeVisible()
    await page.goBack()
    await page.goBack()
    // the address is the subject: the browser is at the report of the first book again
    await expect(page).toHaveURL(bookPath('reports/[0-9A-HJKMNP-TV-Z]{26}(\\?.*)?', first.slug))
    await expect(table(page)).toContainText(first.memo)
    await expect(table(page)).not.toContainText(second.memo)
})

test('New report opens the builder in the book, and Save as keeps a copy in it', async ({
    page,
    server,
}) => {
    const book = await startBook(page, server, 1_234)
    await openReportList(page)
    // The button has a key
    await expect(shown(page, 'books-reports-new')).toBeVisible()
    await page.keyboard.press('n')
    const dialog = page.getByTestId('books-reports-new-dialog')
    const sources = dialog.locator('[data-testid^="books-reports-new-source-"]')
    await expect(sources.first()).toBeVisible()
    const ids = await sources.evaluateAll(all => all.map(one => one.getAttribute('data-testid')))
    expect(ids.map(id => id?.replace('books-reports-new-source-', '')).sort()).toEqual([
        'books.account_balances',
        'books.accounts',
        'books.journal_entries',
        'books.journal_lines',
    ])

    await dialog.getByTestId('books-reports-new-source-books.journal_lines').click()
    await expect(shown(page, 'report-builder')).toBeVisible()
    // the address is the subject: the builder is on a route of the book
    await expect(page).toHaveURL(bookPath('reports/new\\?source=books\\.journal_lines', book.slug))
    await shown(page, 'report-back').click()
    await expect(shown(page, 'books-reports')).toBeVisible()

    await openReport(page, 'General Ledger')
    const title = uniqueName('General Ledger copy')
    await page.getByTestId('report-save-as').click()
    const prompt = page.getByRole('textbox', { name: 'Save as', exact: true })
    await prompt.fill(title)
    await prompt.press('Enter')
    await expect(shown(page, 'report-title')).toHaveText(title)
    // the address is the subject: the copy is on a route of the book
    await expect(page).toHaveURL(bookPath('reports/[0-9A-HJKMNP-TV-Z]{26}(\\?.*)?', book.slug))
    await openReportList(page)
    await expect(shown(page, 'books-reports-group-saved')).toContainText(title)
})

test('a shared report runs on the book of each reader, and a guest of one book has no other', async ({
    page,
    browser,
    server,
    newMember,
}) => {
    const reader = await newMember('member')
    const guest = await newMember('guest')
    const book = await startBook(page, server, 1_234)
    await giveRole(page, reader.email, 'read_only')
    const other = await makeBook(page, server, 700)
    await giveRole(page, guest.email, 'read_only')
    await switchToBook(page, book.slug)
    const title = uniqueName('Shared debit')
    await saveDebitReport(page, title)
    await share(page, reader)
    const id = new URL(page.url()).pathname.split('/').pop()

    const readerContext = await browser.newContext()
    const readerPage = await readerContext.newPage()
    await loginAs(readerPage, reader.email, reader.password)
    await navigateToPackage(readerPage, 'books')
    await switchToBook(readerPage, book.slug)
    await openReportList(readerPage)
    await openReport(readerPage, title)
    await expect(table(readerPage)).toContainText(book.bank)
    await expect(table(readerPage)).toContainText('$12.34')
    await readerContext.close()

    const guestContext = await browser.newContext()
    const guestPage = await guestContext.newPage()
    await loginAs(guestPage, guest.email, guest.password)
    await navigateToPackage(guestPage, 'books')
    await expect(shown(guestPage, `books-book-stack-${other.slug}`)).toBeVisible()
    await openReportList(guestPage)
    // The guest has no access to the package, so no source to make a report from
    await expect(shown(guestPage, 'books-reports-empty')).toHaveText(
        'No reports for you yet. A report shows here when a person shares one with you.'
    )
    await expect(guestPage.getByTestId('books-reports-new')).toHaveCount(0)
    await share(page, guest)
    // The report runs on the one book of the guest, with the rows of that book and no other
    await openReport(guestPage, title)
    await expect(table(guestPage)).toContainText(other.bank)
    await expect(table(guestPage)).toContainText('$7.00')
    await expect(table(guestPage)).not.toContainText(book.bank)
    await expect(table(guestPage)).not.toContainText('$12.34')
    const [home] = guestPage.url().split(`/${other.slug}/`)
    // full load: the guest types the address of the report in the other book
    await guestPage.goto(`${home}/${book.slug}/reports/${id}`)
    await expect(shown(guestPage, 'books-book-missing')).toBeVisible()
    await guestContext.close()
})

test('an open report shows a post of another person, and only of its book', async ({
    page,
    browser,
    server,
    newMember,
}) => {
    const reader = await newMember('member')
    const book = await startBook(page, server, 1_234)
    await giveRole(page, reader.email, 'read_only')
    const other = await makeBook(page, server, 5_000)
    await switchToBook(page, book.slug)
    const title = uniqueName('Live debit')
    await saveDebitReport(page, title)
    await share(page, reader)

    const context = await browser.newContext()
    const theirs = await context.newPage()
    await loginAs(theirs, reader.email, reader.password)
    await navigateToPackage(theirs, 'books')
    await switchToBook(theirs, book.slug)
    await openReportList(theirs)
    await openReport(theirs, title)
    await expect(table(theirs)).toContainText('$12.34')

    await other.post(700)
    await book.post(100)
    // A report with the post of the other book would have another figure, or its account
    await expect(table(theirs)).toContainText('$13.34')
    await expect(table(theirs)).not.toContainText(other.bank)
    await expect(table(theirs)).not.toContainText('$57.00')
    await context.close()
})
