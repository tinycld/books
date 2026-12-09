import { expect, type Page, type Request, test } from '@playwright/test'
import { login, navigateToPackage } from '@tinycld/core/e2e-helpers'
import { DESKTOP, PHONE } from './account-register-helpers'
import { pressBooksNav } from './books-nav-helpers'
import { uniqueName } from './record-form-helpers'

// The Books settings sections in core Settings (unit p1-sidebar-shortcuts, added item
// (b)): Settings lists them under Books, a section opened there saves, and the Books
// settings screen shows what it saved (one implementation behind two entry points).
//
// The test saves the Company section, which is on the one shared books_settings row that
// books-settings.spec.ts saves on another worker. It owns the website: it writes values
// unique to its run, which no other test writes or reads, and asserts only those. A Company
// save writes only the fields typed in the form, so it leaves the other tests' fields.
//
// Not covered by e2e: a user who is not a core admin (core shows package panels to core
// admins only; core's own specs hold that), the panel's no-access and admin-only notes
// (tests/section-panel.test.tsx), and the hidden book picker with one book: the e2e
// database holds two books, and no core admin reads only one (`showsBookPicker` in
// tests/book-switcher.test.ts).

const SECTION_SLUGS = [
    'company',
    'accounting',
    'sales',
    'purchases',
    'numbering',
    'form-1099',
    'access',
    'books',
]

function shown(page: Page, testId: string) {
    return page.getByTestId(testId).filter({ visible: true })
}

async function expectSaved(page: Page) {
    const toast = page.getByText('Saved.', { exact: true })
    await expect(toast.first()).toBeVisible()
    // Wait for the toast to leave so the next save cannot be confused with this one.
    await expect(toast).toHaveCount(0)
}

// Core Settings, then the Books panel `slug`. The settings rail item exists only at the
// desktop width.
async function openCorePanel(page: Page, slug: string) {
    await page.getByTestId('nav-settings').click()
    const index = page.getByTestId('settings-index')
    await index.waitFor({ state: 'visible' })
    await index.getByTestId(`settings-org-books-${slug}`).click()
    await expect(page).toHaveURL(new RegExp(`/a/settings/books/${slug}$`))
    await expect(shown(page, 'books-settings-panel')).toBeVisible()
}

// Core Settings and the Books settings screen both stay mounted once opened, and both
// hold a Company form. The visible filter cannot tell them apart: the stack keeps a
// screen that was pushed over sized, so Playwright counts both as visible and a bare
// test id fails strict mode. Every field is read inside the panel or the Books screen.
function inPanel(page: Page, testId: string) {
    return shown(page, 'books-settings-panel').getByTestId(testId)
}

function uniqueWebsite(): string {
    return `https://${uniqueName('core-settings').replace(/[^a-z0-9]/gi, '-')}.example`
}

async function saveWebsite(page: Page, value: string) {
    await inPanel(page, 'books-settings-company-website').fill(value)
    const save = inPanel(page, 'books-settings-save')
    await save.scrollIntoViewIfNeeded()
    await save.click()
    await expectSaved(page)
}

test.describe('settings-in-core: Books sections in core Settings', () => {
    test.use({ viewport: DESKTOP })

    test('Settings lists the Books sections, one saves, and Books settings shows the value', async ({
        page,
    }) => {
        await login(page)
        // Never press the rail during the redirect after the login: open a package first.
        await navigateToPackage(page, 'books')
        await page.getByTestId('nav-settings').click()
        const index = page.getByTestId('settings-index')
        await index.waitFor({ state: 'visible' })
        for (const slug of SECTION_SLUGS) {
            await expect(index.getByTestId(`settings-org-books-${slug}`)).toBeVisible()
        }
        await expect(index.getByTestId('settings-org-books-form-1099')).toContainText('1099s')

        await index.getByTestId('settings-org-books-company').click()
        await expect(page).toHaveURL(/\/a\/settings\/books\/company$/)
        const panel = shown(page, 'books-settings-panel')
        await expect(panel).toBeVisible()
        // The panel is the section alone: no Books settings shell, rail or back bar in it.
        await expect(page.getByTestId('books-settings')).toHaveCount(0)

        const website = inPanel(page, 'books-settings-company-website')
        await expect(website).toBeVisible()
        const typed = uniqueWebsite()
        await saveWebsite(page, typed)

        // The Books settings screen reads the same row.
        await navigateToPackage(page, 'books')
        await pressBooksNav(page, 'settings')
        await expect(shown(page, 'books-settings')).toBeVisible()
        await expect(
            shown(page, 'books-settings').getByTestId('books-settings-company-website')
        ).toHaveValue(typed)

        // On a phone the panel fills the screen and scrolls: Save, the last control, is reached.
        await openCorePanel(page, 'company')
        await page.setViewportSize(PHONE)
        // A reload mounts the panel fresh, so its value can only come from the saved row.
        await page.reload()
        await expect(shown(page, 'books-settings-panel')).toBeVisible()
        await expect(inPanel(page, 'books-settings-company-website')).toHaveValue(typed)
        const typedOnPhone = uniqueWebsite()
        await saveWebsite(page, typedOnPhone)
        await expect(inPanel(page, 'books-settings-company-website')).toHaveValue(typedOnPhone)
    })

    // The waits match the routed read exactly: the same records path, not a realtime URL or
    // another collection whose name starts with books_books.
    const BOOKS_RECORDS_PATH = '/api/collections/books_books/records'
    const isBooksRead = (request: Request) => new URL(request.url()).pathname === BOOKS_RECORDS_PATH

    // A faked 400 stands in for a read that fails: pbtsdb retries a 5xx or a network failure
    // forever and never reports an error, but a 4xx fails at once.
    //
    // The app can also load a failed read again without help (pbtsdb reloads its collections
    // when realtime reconnects or the page returns to the foreground), so no step depends on
    // timing. The fake fails every read until the test lets one through, and that read waits
    // for a release, so a reload that nobody asked for cannot load the panel early.
    for (const { slug, loaded } of [
        { slug: 'company', loaded: 'books-settings-company-website' },
        { slug: 'books', loaded: 'books-books' },
    ]) {
        test(`a failed books read in the ${slug} panel of core Settings shows Retry, and Retry loads it`, async ({
            page,
        }) => {
            const booksRead = `**${BOOKS_RECORDS_PATH}?*`
            let mode: 'fail' | 'hold' | 'pass' = 'fail'
            let release = () => {}
            const released = new Promise<void>(resolve => {
                release = resolve
            })
            // Before sign-in, so no earlier read has filled the store.
            await page.route(booksRead, async route => {
                if (mode === 'fail') return route.fulfill({ status: 400, body: '{}' })
                if (mode === 'hold') await released
                return route.continue()
            })
            await login(page)
            await navigateToPackage(page, 'settings')
            const index = page.getByTestId('settings-index')
            await index.waitFor({ state: 'visible' })
            await index.getByTestId(`settings-org-books-${slug}`).click()
            // Read inside the panel: the Books sidebar shows the same frame behind Settings.
            await expect(inPanel(page, 'books-books-error')).toBeVisible()

            // Retry sends a new read, which fails again: the frame stays.
            const failedRead = page.waitForRequest(isBooksRead)
            await inPanel(page, 'books-books-retry').click()
            await failedRead
            await expect(inPanel(page, 'books-books-error')).toBeVisible()

            // The next Retry sends a read that waits; the panel loads only after its release.
            mode = 'hold'
            const heldRead = page.waitForRequest(isBooksRead)
            await inPanel(page, 'books-books-retry').click()
            await heldRead
            // While the read waits, the error frame is gone: Retry restarted the read, and a
            // reload that nobody asked for cannot do that while every read fails.
            await expect(inPanel(page, 'books-books-error')).toHaveCount(0)
            mode = 'pass'
            release()
            await expect(inPanel(page, loaded)).toBeVisible()
            await expect(inPanel(page, 'books-books-error')).toHaveCount(0)
        })
    }
})
