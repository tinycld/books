import { readFile } from 'node:fs/promises'
import { type Browser, expect, type Page, test } from '@playwright/test'
import {
    login,
    test as memberTest,
    navigateToPackage,
    signInAsCollaborator,
    TEST_COLLABORATOR_EMAIL,
    TEST_COLLABORATOR_NAME,
    TEST_USER_EMAIL,
    TEST_USER_NAME,
} from '@tinycld/core/e2e-helpers'
import { CUSTOMER_IDS, CUSTOMERS } from '../../tinycld/books/lib/customer-form-fixture'
import { ESTIMATE_IDS } from '../../tinycld/books/lib/estimate-form-fixture'
import { PRODUCT_IDS, PRODUCTS } from '../../tinycld/books/lib/products-services-fixture'
import { bookUrl } from './book-path'
import {
    accessRow,
    chipOf,
    collaboratorLevel,
    DESCRIPTIONS,
    LABELS,
    LEVELS,
    type Level,
    setCollaboratorLevel,
    userIdOf,
} from './books-access-helpers'
import { pressBooksNav, waitForBooksLanding } from './books-nav-helpers'
import {
    openPublicPage,
    publicCard,
    publicLinkOf,
    seededEstimateToken,
} from './estimate-public-link-helpers'
import { openNewInvoice, pickInvoiceCustomer, pickLineProduct } from './invoice-helpers'
import { openOtherBooksPage } from './journal-entries-helpers'
import { openOpeningBalances } from './opening-balances-helpers'
import { uniqueName } from './record-form-helpers'
import { superuserClient } from './superuser-seed'

// The e2e database is shared, so every test sets its own values through the UI. Nothing here
// reads or writes PocketBase directly, except the superuser reset of the setup markers before
// the setup wizard tests (see resetSetupToUnfinished). The tests of this file run in
// declaration order in one worker: the Settings screen tests first, the wizard tests last,
// because the wizard flow completes setup.
// The Company fields are on the one shared books_settings row, which other spec files read
// (reports and the customer pages show the business name, email and phone) and which
// settings-in-core.spec.ts saves (the website) on another worker. So each Company field has
// one owner: the business name, email and phone are seeded (seed.ts) and no test changes
// them; the Company test owns the tax ID, the wizard resume test owns the address, and
// settings-in-core owns the website. A test writes a value unique to its run and asserts only
// that value. A Company save writes only the fields typed in the form (useSettingsForm), so a
// save on one worker never puts back an old value of another worker's field.
// The 'vendor-1099:' describe writes the shared settings row too (the 1099 reporting
// threshold), so it lives here, and it puts back the threshold it changed.
// The wizard test shows the Inventory costing part but picks no method and reads no stored
// value: the costing method is shared and locks at the first inventory transaction, which
// inventory.spec.ts may post first. The unit tests pin the wizard's write of
// costing_method instead (tests/useBooksSetup.test.tsx, "useBooksSetup costing method",
// and tests/setup-parts.test.tsx, "saves the picked method when the book is created").

const DESKTOP = { width: 1280, height: 800 }
const PHONE = { width: 390, height: 844 }

// A 1×1 transparent PNG, so the spec needs no fixture file.
const PIXEL_PNG = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
    'base64'
)

// A screen that is covered in the navigation stack stays mounted but hidden, so only the visible match counts.
function id(page: Page, testId: string) {
    return page.locator(`[data-testid="${testId}"]:visible`)
}

// Opens the customer's page of a seeded estimate of the default book, as a customer who never
// signed in, and checks whether it draws a logo. With no logo it first waits until the page
// has had the logo route's answer, so a page that draws none is not read before it could
// have drawn one.
async function expectPublicEstimateLogo(page: Page, browser: Browser, isShown: boolean) {
    const token = await seededEstimateToken(page, ESTIMATE_IDS.pending)
    const logoPath = `/api/books/public/estimates/${token}/logo`
    const customer = await openPublicPage(browser, publicLinkOf(page, token))
    try {
        const q = customer.page
        const answer = await q.request.get(logoPath)
        expect(answer.status()).toBe(isShown ? 200 : 404)
        await expect(publicCard(q)).toBeVisible()
        const logo = q.getByTestId('estimate-public-logo')
        if (isShown) {
            await expect(logo).toBeVisible()
            return
        }
        await expect
            .poll(() =>
                q.evaluate(
                    path =>
                        performance
                            .getEntriesByType('resource')
                            .some(entry => entry.name.endsWith(path)),
                    logoPath
                )
            )
            .toBe(true)
        await expect(logo).toHaveCount(0)
    } finally {
        await customer.close()
    }
}

async function openSettings(page: Page) {
    await login(page)
    await navigateToPackage(page, 'books')
    await pressBooksNav(page, 'settings')
    await expect(id(page, 'books-settings')).toBeVisible()
}

// The wide rail swaps sections in place; the index route shows Company without navigating.
async function openRailSection(page: Page, section: string) {
    await id(page, `books-settings-section-${section}`).click()
    await expect(page).toHaveURL(bookUrl(`settings/${section}$`))
    await expect(id(page, 'books-settings')).toBeVisible()
}

async function expectSaved(page: Page) {
    const toast = page.getByText('Saved.', { exact: true })
    await expect(toast.first()).toBeVisible()
    // Wait for the toast to leave so the next save cannot be confused with this one.
    await expect(toast).toHaveCount(0)
}

async function pickMenuItem(page: Page, trigger: string, item: string) {
    await id(page, trigger).click()
    await id(page, item).click()
}

async function pickGrantPerson(page: Page, name: string) {
    await id(page, 'books-settings-grant-user').click()
    await page
        .locator('[data-testid^="books-settings-grant-user-"]')
        .filter({ hasText: name })
        .click()
}

async function grantOverride(page: Page, name: string, reason: string) {
    await id(page, 'books-settings-grant').click()
    await expect(id(page, 'books-settings-grant-dialog')).toBeVisible()
    await pickGrantPerson(page, name)
    await id(page, 'books-settings-grant-reason').fill(reason)
    await pickMenuItem(page, 'books-settings-grant-lasts', 'books-settings-grant-lasts-24h')
    await id(page, 'books-settings-grant-submit').click()
    await expect(id(page, 'books-settings-grant-dialog')).toHaveCount(0)
}

function overrideRow(page: Page, reason: string) {
    return page.locator('[data-testid^="books-settings-override-"]').filter({ hasText: reason })
}

async function revokeOverride(page: Page, reason: string) {
    const row = overrideRow(page, reason)
    await row.getByRole('button', { name: 'Revoke' }).click()
    await id(page, 'books-settings-revoke-confirm').click()
    await expect(row.getByRole('button', { name: 'Revoke' })).toHaveCount(0)
}

async function setCloseDate(page: Page, date: string) {
    const toggle = id(page, 'books-settings-close-toggle')
    if ((await toggle.getAttribute('aria-checked')) !== 'true') await toggle.click()
    await id(page, 'books-settings-close-date').fill(date)
    await id(page, 'books-settings-close-save').click()
    await expectSaved(page)
}

async function clearCloseDate(page: Page) {
    await id(page, 'books-settings-close-toggle').click()
    await id(page, 'books-settings-close-save').click()
    await expect(page.getByText('Reopen closed periods?')).toBeVisible()
    await id(page, 'books-settings-reopen-confirm').click()
    await expectSaved(page)
}

// Runs every restore step even when an earlier one throws, then rethrows the first failure,
// so one broken restore cannot leave the shared database changed or hide the others.
async function runRestores(steps: Array<() => Promise<void>>) {
    let first: unknown
    let failed = false
    for (const step of steps) {
        try {
            await step()
        } catch (error) {
            if (!failed) {
                failed = true
                first = error
            }
        }
    }
    if (failed) throw first
}

// Leaves the page on the opening balances form, with its date field shown. A book whose
// opening entry is posted shows the posted view first; Edit balances opens the form, and
// nothing is written until a save.
async function openOpeningForm(page: Page) {
    await openOpeningBalances(page)
    const date = page.getByTestId('opening-date')
    const edit = page.getByRole('button', { name: 'Edit balances' })
    await expect(date.or(edit).first()).toBeVisible()
    if (!(await date.isVisible())) await edit.click()
    await expect(date).toBeVisible()
}

test.describe('books-settings: Settings screens', () => {
    // The business name and the email are fields no test changes: the test types over them to
    // see the refusals and types them back, so it never saves them. It saves the tax ID, the
    // Company field it owns, with a value unique to this run.
    test('Company: validates email and legal name, saves, and keeps the saved value', async ({
        page,
    }) => {
        await openSettings(page)
        const name = id(page, 'books-settings-company-business-name')
        const taxId = id(page, 'books-settings-company-tax-id')
        const email = id(page, 'books-settings-company-email')
        const save = id(page, 'books-settings-save')
        await expect(name).not.toHaveValue('')
        const originalName = await name.inputValue()
        const originalEmail = await email.inputValue()
        await expect(save).toBeDisabled()

        await name.fill('')
        await save.click()
        await expect(page.getByText('Enter the legal business name')).toHaveCount(1)
        await expect(name).toHaveValue('')
        await name.fill(originalName)
        await expect(save).toBeDisabled()

        await email.fill('not-an-email')
        await save.click()
        await expect(page.getByText('Enter a valid email address')).toBeVisible()
        await expect(email).toHaveValue('not-an-email')
        await email.fill(originalEmail)
        await expect(save).toBeDisabled()

        // At most 20 characters (companySchema).
        const savedTaxId = `E2E ${Date.now()}`
        await taxId.fill(savedTaxId)
        await save.click()
        await expectSaved(page)
        await expect(save).toBeDisabled()

        await openRailSection(page, 'numbering')
        await expect(id(page, 'books-settings-numbering')).toBeVisible()
        await openRailSection(page, 'company')
        await expect(taxId).toHaveValue(savedTaxId)
    })

    // The business name is seeded and no test changes it, so the name read here stays.
    test('Company: the phone list shows the saved name and opens the form', async ({ page }) => {
        await openSettings(page)
        await openRailSection(page, 'numbering')
        await openRailSection(page, 'company')
        const name = id(page, 'books-settings-company-business-name')
        await expect(name).not.toHaveValue('')
        const saved = await name.inputValue()

        await page.setViewportSize(PHONE)
        await id(page, 'books-settings-back').click()
        await expect(id(page, 'books-settings-section-company')).toContainText(saved)
        await id(page, 'books-settings-section-company').click()
        await expect(name).toHaveValue(saved)
    })

    // The logo is on the shared settings row, which the PDFs and the public pages draw. The
    // "book logo setting" project runs this test before the specs that expect no logo, and the
    // test removes the logo in `finally` too, so a failure never leaves it for them.
    test('Company: book logo setting: a book logo can be uploaded and removed', async ({
        page,
        browser,
    }) => {
        await openSettings(page)
        const image = id(page, 'books-settings-logo-image')
        const fallback = id(page, 'books-settings-logo-fallback')
        const remove = id(page, 'books-settings-logo-remove')
        // Once the PATCH is sent the logo may land at any time, so `finally` waits for its
        // answer before it removes the logo; a check of the screen alone could run too early.
        const isUpload = (method: string, url: string) =>
            method === 'PATCH' && url.includes('/api/collections/books_settings/records/')
        let uploadAnswer: Promise<unknown> | undefined
        page.on('request', request => {
            if (!uploadAnswer && isUpload(request.method(), request.url())) {
                uploadAnswer = request.response()
            }
        })
        try {
            const chooser = page.waitForEvent('filechooser')
            await id(page, 'books-settings-logo-upload').click()
            await (await chooser).setFiles({
                name: 'logo.png',
                mimeType: 'image/png',
                buffer: PIXEL_PNG,
            })
            await expect(image).toBeVisible()
            await expect(fallback).toHaveCount(0)

            // The customer's page of an estimate in this book draws the book's logo.
            await expectPublicEstimateLogo(page, browser, true)

            const removed = page.waitForResponse(response =>
                isUpload(response.request().method(), response.url())
            )
            await remove.click()
            await expect(image).toHaveCount(0)
            await expect(fallback).toHaveText('PDFs and emails use the organization logo.')
            await removed
            // With no book logo the route answers 404, and with no organization logo (the e2e
            // deployment has none) the page draws no logo.
            await expectPublicEstimateLogo(page, browser, false)
        } finally {
            if (uploadAnswer) {
                await uploadAnswer
                if (await remove.isVisible()) {
                    await remove.click()
                    await expect(image).toHaveCount(0)
                }
            }
        }
    })

    async function openAccounting(page: Page) {
        await openSettings(page)
        await openRailSection(page, 'accounting')
        await expect(id(page, 'books-settings-fiscal-month')).toBeVisible()
    }

    test('Accounting: fiscal year saves', async ({ page }) => {
        await openAccounting(page)
        const fiscalSave = id(page, 'books-settings-fiscal-save')
        await expect(fiscalSave).toBeDisabled()

        try {
            await pickMenuItem(page, 'books-settings-fiscal-month', 'books-settings-fiscal-month-7')
            await expect(id(page, 'books-settings-fiscal-month')).toContainText('July')
            await fiscalSave.click()
            await expectSaved(page)
            await expect(fiscalSave).toBeDisabled()
        } finally {
            await runRestores([
                async () => {
                    await pickMenuItem(
                        page,
                        'books-settings-fiscal-month',
                        'books-settings-fiscal-month-1'
                    )
                    await fiscalSave.click()
                    await expectSaved(page)
                    await expect(id(page, 'books-settings-fiscal-month')).toContainText('January')
                },
            ])
        }
    })

    test('Accounting: close date validates, saves, asks before reopening, and clears', async ({
        page,
    }) => {
        await openAccounting(page)
        const dateInput = id(page, 'books-settings-close-date')
        const closeSave = id(page, 'books-settings-close-save')
        let hasCloseDate = false

        try {
            await id(page, 'books-settings-close-toggle').click()
            await dateInput.fill('2026-02-30')
            await closeSave.click()
            await expect(page.getByText('Enter a real date as YYYY-MM-DD')).toHaveCount(1)
            await expect(id(page, 'books-settings-close-date-error')).toHaveCount(1)
            await expect(page.getByText('close_date:', { exact: false })).toHaveCount(0)

            await dateInput.fill('2026-06-30')
            await closeSave.click()
            hasCloseDate = true
            await expectSaved(page)
            await expect(page.getByText('No one can post into the closed period.')).toBeVisible()

            await dateInput.fill('2026-05-31')
            await closeSave.click()
            await expect(page.getByText('Reopen closed periods?')).toBeVisible()
            await expect(page.getByText('Jun 30, 2026', { exact: false })).toBeVisible()
            await id(page, 'books-settings-reopen-cancel').click()
            await expect(page.getByText('Reopen closed periods?')).toHaveCount(0)
            await expect(dateInput).toHaveValue('2026-05-31')
            await expect(closeSave).toBeEnabled()

            await closeSave.click()
            await id(page, 'books-settings-reopen-confirm').click()
            await expectSaved(page)

            await clearCloseDate(page)
            hasCloseDate = false
            await expect(page.getByText('Set a close date to grant overrides.')).toBeVisible()
            await expect(id(page, 'books-settings-grant')).toHaveCount(0)
        } finally {
            await runRestores([
                async () => {
                    if (hasCloseDate) await clearCloseDate(page)
                },
            ])
        }
    })

    // Past overrides of other tests (the collaborator-level project runs first) stay in the
    // shared list, so the count is read before this test's own grant and checked relative to it.
    // The count is read only once the overrides list has loaded: Grant shows only then, and the
    // loading state is gone, so a missing toggle means no past override, not a list in flight.
    async function pastOverrideCount(page: Page) {
        await expect(id(page, 'books-settings-overrides-loading')).toHaveCount(0)
        await expect(id(page, 'books-settings-grant')).toBeVisible()
        const toggle = id(page, 'books-settings-history-toggle')
        if ((await toggle.count()) === 0) return 0
        const match = /\((\d+)\)/.exec(await toggle.innerText())
        if (!match) throw new Error('past overrides toggle shows no count')
        return Number(match[1])
    }

    test('Accounting: override grant validates, shows, cancels and revokes', async ({ page }) => {
        await openAccounting(page)
        // A revoked override stays in the past list, so a fixed reason would match the
        // rows that earlier runs left there.
        const reason = uniqueName('E2E year-end adjustments')
        let hasCloseDate = false

        try {
            hasCloseDate = true
            await setCloseDate(page, '2026-06-30')
            await expect(id(page, 'books-settings-grant')).toBeVisible()
            const pastBefore = await pastOverrideCount(page)

            await id(page, 'books-settings-grant').click()
            await expect(id(page, 'books-settings-grant-dialog')).toBeVisible()
            await pickGrantPerson(page, TEST_USER_NAME)
            await id(page, 'books-settings-grant-reason').fill('ab')
            await id(page, 'books-settings-grant-submit').click()
            await expect(page.getByText('Enter a reason of at least 3 characters')).toBeVisible()
            await id(page, 'books-settings-grant-reason').fill(reason)
            await pickMenuItem(page, 'books-settings-grant-lasts', 'books-settings-grant-lasts-24h')
            await expect(id(page, 'books-settings-grant-lasts')).toContainText('24 hours')
            await id(page, 'books-settings-grant-submit').click()
            await expect(id(page, 'books-settings-grant-dialog')).toHaveCount(0)

            const granted = overrideRow(page, reason)
            await expect(granted).toContainText(TEST_USER_NAME)

            await granted.getByRole('button', { name: 'Revoke' }).click()
            await expect(page.getByText(`Revoke ${TEST_USER_NAME}'s override?`)).toBeVisible()
            await page.getByRole('button', { name: 'Cancel' }).click()
            await expect(granted.getByRole('button', { name: 'Revoke' })).toBeVisible()

            await granted.getByRole('button', { name: 'Revoke' }).click()
            await id(page, 'books-settings-revoke-confirm').click()
            await expect(id(page, 'books-settings-history-toggle')).toHaveText(
                `Show past overrides (${pastBefore + 1})`
            )
            await id(page, 'books-settings-history-toggle').click()
            const past = overrideRow(page, reason)
            await expect(past).toBeVisible()
            await expect(past.getByRole('button', { name: 'Revoke' })).toHaveCount(0)
        } finally {
            await runRestores([
                async () => {
                    if (hasCloseDate) await clearCloseDate(page)
                },
            ])
        }
    })

    // The opening form with a close-date override (GL-09). One viewport: the rule is the
    // form's schema, the same at every size. The form validates as the person types, so
    // the test saves nothing in the opening form.
    // What this does not cover: the post. A posted opening entry is permanent in the
    // shared database; the server's check of a post with an override has Go tests.
    test('Opening balances: a closed date is refused without an override, accepted with one, and refused again when it ends', async ({
        page,
    }) => {
        const closeDate = '2026-06-30'
        const closedText = 'Books are closed through Jun 30, 2026. Pick a later date.'
        const reason = 'E2E opening balances override'
        await openAccounting(page)
        let hasCloseDate = false
        let hasOverride = false
        // The opening form stays open in a second tab while this tab changes the
        // override, as when an admin grants one to a person who is at the form.
        let formTab: Page | undefined

        try {
            hasCloseDate = true
            await setCloseDate(page, closeDate)

            formTab = await openOtherBooksPage(page)
            await openOpeningForm(formTab)
            const date = formTab.getByTestId('opening-date')
            const closed = formTab.getByText(closedText)
            await date.fill(closeDate)
            await expect(closed.first()).toBeVisible()

            hasOverride = true
            await grantOverride(page, TEST_USER_NAME, reason)
            await expect(overrideRow(page, reason)).toBeVisible()
            // The form checks the date again when the override starts: the error
            // leaves with no edit and no reload.
            await expect(closed).toHaveCount(0)
            await expect(date).toHaveValue(closeDate)

            // And again when it ends.
            await revokeOverride(page, reason)
            hasOverride = false
            await expect(closed.first()).toBeVisible()
        } finally {
            await runRestores([
                async () => {
                    await formTab?.close()
                },
                async () => {
                    if (hasOverride) await revokeOverride(page, reason)
                },
                async () => {
                    if (hasCloseDate) await clearCloseDate(page)
                },
            ])
        }
    })

    // The close date refuses an admin's post as it refuses any other. Under the refusal the
    // admin states a reason for an override, then posts again: no post into a closed period
    // goes through on one press. The server's rule has Go tests (posting_test.go,
    // closed_cash_test.go); this covers the admin's way to the override from the form.
    test('Accounting: an admin overrides the close date under a refused invoice post, then posts', async ({
        page,
    }) => {
        const closeDate = '2026-06-30'
        const reason = uniqueName('E2E post override')
        const memo = uniqueName('Closed period invoice')
        const customer = CUSTOMERS.find(c => c.id === CUSTOMER_IDS.harborview)?.display_name ?? ''
        const service = PRODUCTS.find(p => p.id === PRODUCT_IDS.taxPrep)?.name ?? ''
        await openAccounting(page)
        let hasCloseDate = false
        let hasOverride = false
        let formTab: Page | undefined

        try {
            hasCloseDate = true
            await setCloseDate(page, closeDate)

            formTab = await openOtherBooksPage(page, ['entries'])
            await openNewInvoice(formTab)
            await pickInvoiceCustomer(formTab, customer)
            await pickLineProduct(formTab, 0, service)
            await formTab.getByTestId('form-input-date').fill('2026-06-15')
            await formTab.getByTestId('form-input-memo').fill(memo)
            await formTab.getByTestId('invoice-post').click()
            await expect(formTab.getByTestId('invoice-error-summary')).toContainText(
                'The books are closed through'
            )
            await expect(formTab.getByTestId('invoice-read-only')).toHaveCount(0)

            hasOverride = true
            await formTab.getByTestId('books-close-override-open').click()
            await expect(formTab.getByTestId('books-settings-grant-dialog')).toBeVisible()
            await formTab.getByTestId('books-settings-grant-reason').fill(reason)
            await formTab.getByTestId('books-settings-grant-submit').click()
            await expect(formTab.getByTestId('books-settings-grant-dialog')).toHaveCount(0)
            await expect(formTab.getByTestId('books-close-override-note')).toContainText(
                'You hold a close-date override'
            )
            await expect(formTab.getByTestId('books-close-override-open')).toHaveCount(0)

            await formTab.getByTestId('invoice-post').click()
            await expect(formTab.getByTestId('invoice-read-only')).toBeVisible()
            // The override is in the Settings log, with the reason the admin gave.
            await expect(overrideRow(page, reason)).toBeVisible()
        } finally {
            await runRestores([
                async () => {
                    await formTab?.close()
                },
                async () => {
                    if (hasOverride) await revokeOverride(page, reason)
                },
                async () => {
                    if (hasCloseDate) await clearCloseDate(page)
                },
            ])
        }
    })

    test('Numbering: preview, server refusal, forward-only save', async ({ page }) => {
        await openSettings(page)
        await openRailSection(page, 'numbering')
        const prefix = id(page, 'books-settings-seq-journal-prefix')
        const next = id(page, 'books-settings-seq-journal-next')
        const save = id(page, 'books-settings-seq-journal-save')
        const preview = id(page, 'books-settings-seq-journal-preview')
        await expect(preview).toContainText('Next entry:')

        // The Estimates card: its preview names the next estimate (other specs take
        // numbers, so only the prefix is checked) and its helper says estimates are saved.
        const estimates = id(page, 'books-settings-seq-estimate')
        await expect(estimates).toBeVisible()
        await expect(id(page, 'books-settings-seq-estimate-preview')).toContainText(
            'Next estimate:'
        )
        await expect(estimates).toContainText('estimates saved from now on')

        // The Write-offs card (write-off spec Q6): no prefix, and its preview names the next
        // write-off (the seed and other specs take numbers, so the number is not checked).
        await expect(id(page, 'books-settings-seq-write_off')).toBeVisible()
        await expect(id(page, 'books-settings-seq-write_off-prefix')).toHaveValue('')
        await expect(id(page, 'books-settings-seq-write_off-preview')).toContainText(
            'Next write-off:'
        )

        // The Statements card (statements spec §4.8): prefix ST-, and a statement takes its
        // number when it is saved. The seed and other specs save statements, so the next
        // number is 1001 or higher, not a fixed value.
        const statements = id(page, 'books-settings-seq-statement')
        await expect(
            id(page, 'books-settings-numbering').getByText('Statements', { exact: true })
        ).toBeVisible()
        await expect(id(page, 'books-settings-seq-statement-prefix')).toHaveValue('ST-')
        const statementNext = Number(
            await id(page, 'books-settings-seq-statement-next').inputValue()
        )
        expect(statementNext).toBeGreaterThanOrEqual(1001)
        await expect(id(page, 'books-settings-seq-statement-preview')).toHaveText(
            /^Next statement: ST-\d+$/
        )
        await expect(statements).toContainText('statements saved from now on')

        // Parallel workers advance the shared counter, so every save goes above the live value.
        const started = Number(await next.inputValue())
        expect(started).toBeGreaterThan(0)

        await prefix.fill('JE-')
        await next.fill('1')
        await save.click()
        await expect(page.getByText('are already used', { exact: false })).toBeVisible()
        await expect(prefix).toHaveValue('JE-')
        await expect(next).toHaveValue('1')

        const first = started + 1000
        await next.fill(String(first))
        await expect(preview).toHaveText(`Next entry: JE-${first}`)
        // The prefix stays JE-: the books are shared, and the entry specs read the posted
        // number as JE-<n>.
        await save.click()
        await expectSaved(page)
        await expect(next).toHaveValue(String(first))
    })

    test('Access: owner row is locked and search filters the list (collaborator level)', async ({
        page,
    }) => {
        await openSettings(page)
        const collaborator = await signInAsCollaborator(page)
        await collaborator.close()
        await openRailSection(page, 'access')
        const owner = accessRow(page, TEST_USER_EMAIL)
        await expect(owner).toBeVisible()
        const note = owner.locator('[data-testid^="books-settings-access-note-"]')
        await expect(note).toHaveText('Organization owner')
        await expect(owner.getByText('Admin', { exact: true })).toHaveCount(1)
        await expect(owner.getByText(DESCRIPTIONS.admin)).toHaveCount(0)

        const search = id(page, 'books-settings-access-search')
        await search.fill('zzzzqq')
        await expect(id(page, 'books-settings-access-empty')).toHaveText('No one matches zzzzqq.')
        await search.fill('')
        await expect(id(page, 'books-settings-access-empty')).toHaveCount(0)
        await expect(owner).toBeVisible()
        await expect(accessRow(page, TEST_COLLABORATOR_EMAIL)).toBeVisible()

        await search.fill(TEST_COLLABORATOR_EMAIL)
        await expect(owner).toHaveCount(0)
        await expect(accessRow(page, TEST_COLLABORATOR_EMAIL)).toBeVisible()
        await search.fill('')
    })

    test('Access: the owner changes the collaborator through the levels (collaborator level)', async ({
        page,
    }) => {
        await openSettings(page)
        const collaborator = await signInAsCollaborator(page)
        await collaborator.close()
        await openRailSection(page, 'access')
        const row = accessRow(page, TEST_COLLABORATOR_EMAIL)
        await expect(row).toBeVisible()
        const started = await collaboratorLevel(page)
        const userId = await userIdOf(row)
        await expect(id(page, `books-settings-access-level-${userId}`)).toBeVisible()
        await page.setViewportSize(DESKTOP)

        try {
            for (const level of LEVELS) {
                await setCollaboratorLevel(page, level)
                await expect(chipOf(page, userId)).toHaveText(LABELS[level])
            }
        } finally {
            await runRestores([() => setCollaboratorLevel(page, started)])
        }
    })

    // Regression: the mutation reloads books_access to show the saved level. A reload that was cut short
    // used to resolve with no data, and the old level came back after leaving and re-entering the section.
    // The delay holds the unfiltered list request long enough for that to happen every run.
    test('Access: a slow list refresh still shows the saved level after leaving and re-entering (collaborator level)', async ({
        page,
    }) => {
        await page.route(
            /\/api\/collections\/books_access\/records\?(?!.*filter=)/,
            async route => {
                await new Promise(resolve => setTimeout(resolve, 1500))
                await route.continue().catch(() => undefined)
            }
        )
        await openSettings(page)
        const collaborator = await signInAsCollaborator(page)
        await collaborator.close()
        await openRailSection(page, 'access')
        const row = accessRow(page, TEST_COLLABORATOR_EMAIL)
        await expect(row).toBeVisible()
        const started = await collaboratorLevel(page)
        const target: Level = started === 'read_only' ? 'bookkeeper' : 'read_only'

        try {
            await setCollaboratorLevel(page, target)
        } finally {
            await runRestores([() => setCollaboratorLevel(page, started)])
        }
    })

    // Settings gating reads only isAdmin, so the bookkeeper (can write, not admin) is the
    // boundary level; a read-only reader takes the same path.
    test('Access: a bookkeeper reader sees read-only Settings (collaborator level)', async ({
        page,
    }) => {
        await openSettings(page)
        const started = await collaboratorLevel(page)
        let hasCloseDate = false
        let hasOverride = false

        const checkReader = async () => {
            const reader = await signInAsCollaborator(page)
            try {
                const view = reader.page
                await navigateToPackage(view, 'books')
                await pressBooksNav(view, 'settings')
                await expect(id(view, 'books-settings')).toBeVisible()
                await expect(id(view, 'books-settings-section-access')).toHaveCount(0)

                await expect(id(view, 'books-settings-save')).toHaveCount(0)
                await expect(id(view, 'books-settings-company-business-name')).toHaveCount(0)

                await openRailSection(view, 'accounting')
                await expect(id(view, 'books-settings-fiscal-save')).toHaveCount(0)
                await expect(id(view, 'books-settings-close-save')).toHaveCount(0)
                const line = id(view, 'books-settings-own-override')
                await expect(line).toContainText('You can post into the closed period until')
                await expect(line).toContainText('E2E reader reason')

                await openRailSection(view, 'numbering')
                await expect(id(view, 'books-settings-seq-journal')).toBeVisible()
                await expect(id(view, 'books-settings-seq-journal-save')).toHaveCount(0)
                await expect(id(view, 'books-settings-seq-journal-prefix')).toHaveCount(0)
            } finally {
                await reader.close()
            }
        }

        try {
            await setCollaboratorLevel(page, 'bookkeeper')
            await openRailSection(page, 'accounting')
            hasCloseDate = true
            await setCloseDate(page, '2026-06-30')
            hasOverride = true
            await grantOverride(page, TEST_COLLABORATOR_NAME, 'E2E reader reason')
            await expect(overrideRow(page, 'E2E reader reason')).toBeVisible()
            await checkReader()
        } finally {
            await runRestores([
                () => openRailSection(page, 'accounting'),
                async () => {
                    if (hasOverride && (await overrideRow(page, 'E2E reader reason').count()) > 0) {
                        await revokeOverride(page, 'E2E reader reason')
                    }
                },
                async () => {
                    if (hasCloseDate) await clearCloseDate(page)
                },
                () => setCollaboratorLevel(page, started),
            ])
        }
    })

    // Nothing is saved: the draft is typed back to the seeded name, which no test changes.
    test('a dirty Company form keeps its edits across the breakpoint and a rail click', async ({
        page,
    }) => {
        await openSettings(page)
        // The index route shows Company without a section in the URL, and a click on the open
        // section is a no-op there, so visit another section first to land on the section route.
        await openRailSection(page, 'numbering')
        await openRailSection(page, 'company')
        const name = id(page, 'books-settings-company-business-name')
        const save = id(page, 'books-settings-save')
        await expect(name).not.toHaveValue('')
        const original = await name.inputValue()
        await name.fill(`${original} draft`)
        await expect(save).toBeEnabled()
        await name.evaluate(el => {
            ;(el as unknown as Record<string, boolean>).__dirtyProbe = true
        })
        const sameNode = () =>
            name.evaluate(el => (el as unknown as Record<string, boolean>).__dirtyProbe === true)

        for (const size of [PHONE, DESKTOP, PHONE, DESKTOP]) {
            await page.setViewportSize(size)
            await expect(name).toHaveValue(`${original} draft`)
            await expect(save).toBeEnabled()
            expect(await sameNode(), `same input at ${size.width}px`).toBe(true)
        }

        await openRailSection(page, 'company')
        await expect(name).toHaveValue(`${original} draft`)
        await expect(save).toBeEnabled()
        expect(await sameNode()).toBe(true)

        await name.fill(original)
        await expect(save).toBeDisabled()
    })

    test('rail clicks add no history entries and a phone row opens and returns', async ({
        page,
    }) => {
        await openSettings(page)
        // The section list in screen order, in the wide rail and in the phone list: Sales
        // and Purchases sit between Accounting and Numbering (presence and order only; their
        // summaries follow settings that sales-receipt-form-settings.spec.ts,
        // bill-form.spec.ts and expense-form.spec.ts change).
        const sectionOrder = () =>
            page
                .locator('[data-testid^="books-settings-section-"]:visible')
                .evaluateAll(els => els.map(el => el.getAttribute('data-testid')))
        const order = [
            'company',
            'accounting',
            'sales',
            'purchases',
            'numbering',
            'form-1099',
            'access',
            'books',
        ].map(section => `books-settings-section-${section}`)
        await expect.poll(sectionOrder).toEqual(order)
        const historyLength = () => page.evaluate(() => window.history.length)
        const before = await historyLength()
        for (const section of ['numbering', 'accounting', 'company', 'numbering']) {
            await openRailSection(page, section)
            await expect(page).toHaveURL(bookUrl(`settings/${section}$`))
        }
        expect(await historyLength()).toBe(before)

        await page.setViewportSize(PHONE)
        await id(page, 'books-settings-back').click()
        await expect(page).toHaveURL(bookUrl('settings$'))
        await expect(id(page, 'books-settings-section-accounting')).toBeVisible()
        await expect.poll(sectionOrder).toEqual(order)
        await id(page, 'books-settings-section-accounting').click()
        await expect(page).toHaveURL(bookUrl('settings/accounting$'))
        await expect(id(page, 'books-settings-back')).toBeVisible()
        await expect(id(page, 'books-settings-fiscal-month')).toBeVisible()
        await id(page, 'books-settings-back').click()
        await expect(page).toHaveURL(bookUrl('settings$'))
        await expect(id(page, 'books-settings-section-company')).toBeVisible()
        await expect(id(page, 'books-settings-back')).toHaveCount(0)
    })

    test('the Settings sidebar entry is active only on the Settings route', async ({ page }) => {
        await login(page)
        await navigateToPackage(page, 'books')
        const lists = id(page, 'books-nav-lists')
        const settings = id(page, 'books-nav-settings')
        await expect(settings).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
        await settings.click()
        await expect(page).toHaveURL(bookUrl('settings'))
        await expect(settings).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
        await expect(lists).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
    })
})

// A role in the book is a books_book_members row of the shared e2e book. The test takes
// core's `freshMember`, a member of its own whom no other test reads, so it runs on the
// normal parallel workers and changes no level that another test sees. The Book default at
// the end is a step of the test, not a restore: a failure part-way leaves a role only on
// that member, whom no other test reads.
memberTest.describe('books-settings: Access role in this book', () => {
    memberTest(
        'Access: the owner sets a role in this book and puts back the book default',
        async ({ page, freshMember }) => {
            await openSettings(page)
            await openRailSection(page, 'access')
            const row = accessRow(page, freshMember.user.email)
            await expect(row).toBeVisible()
            const userId = await userIdOf(row)
            const source = id(page, `books-settings-access-source-${userId}`)
            const role = id(page, `books-settings-access-book-role-${userId}`)
            // The e2e book's default level is Bookkeeper (migration 2100000053).
            await expect(source).toHaveText('Book default')
            await expect(chipOf(page, userId)).toHaveText(LABELS.bookkeeper)
            await expect(role).toContainText('Book default (Bookkeeper)')

            await role.click()
            await id(page, `books-settings-access-book-role-${userId}-read_only`).click()
            await expect(chipOf(page, userId)).toHaveText(LABELS.read_only)
            await expect(source).toHaveText('Role in this book')
            // The trigger is a div, which toBeEnabled does not read aria-disabled of.
            await expect(role).not.toHaveAttribute('aria-disabled', 'true')

            await role.click()
            await id(page, `books-settings-access-book-role-${userId}-default`).click()
            await expect(chipOf(page, userId)).toHaveText(LABELS.bookkeeper)
            await expect(source).toHaveText('Book default')
        }
    )
})

// The owner row is both the org role and the viewer's own row; the unit test of
// isRoleSelectDisabled tells the two causes apart.
test.describe('books-settings: Access level source', () => {
    test('Access: the role select is off for a person whose level is the org role', async ({
        page,
    }) => {
        await openSettings(page)
        await openRailSection(page, 'access')
        const owner = accessRow(page, TEST_USER_EMAIL)
        const userId = await userIdOf(owner)
        await expect(id(page, `books-settings-access-source-${userId}`)).toHaveText(
            'Organization role'
        )
        await expect(id(page, `books-settings-access-book-role-${userId}`)).toHaveAttribute(
            'aria-disabled',
            'true'
        )
    })
})

const SETTINGS_ROW_ID = 'bookssettings01'
const SETTINGS_ROW_PATH = `/api/collections/books_settings/records/${SETTINGS_ROW_ID}`

// Answers every PATCH of the settings row with `body` (a 400); other requests go on.
function refuseSettingsPatch(page: Page, body: object) {
    return page.route(
        url => url.pathname === SETTINGS_ROW_PATH,
        route =>
            route.request().method() === 'PATCH'
                ? route.fulfill({
                      status: 400,
                      contentType: 'application/json',
                      body: JSON.stringify(body),
                  })
                : route.continue()
    )
}

function settingsPatchAnswered(page: Page) {
    return page.waitForResponse(
        response =>
            response.request().method() === 'PATCH' &&
            new URL(response.url()).pathname === SETTINGS_ROW_PATH
    )
}

test.describe('vendor-1099: Settings → 1099s', () => {
    test('an admin checks and saves the 1099 threshold', async ({ page }) => {
        await openSettings(page)
        await openRailSection(page, 'form-1099')
        const threshold = id(page, 'books-1099-threshold')
        const save = id(page, 'books-1099-threshold-save')
        const summary = page.getByTestId('books-1099-threshold-errors')
        // Core TextInput draws a field error inside the input's wrapper, under the input.
        const underInput = id(page, 'books-1099-threshold-field')
        await expect(threshold).toBeVisible()
        const start = await threshold.inputValue()

        try {
            await threshold.fill('')
            await save.click()
            await expect(underInput).toContainText('Enter an amount, like 2,000.00')

            await threshold.fill('-5')
            await save.click()
            await expect(underInput).toContainText('The threshold cannot be negative')

            await threshold.fill('90,071,992,547,409.92')
            await save.click()
            await expect(underInput).toContainText('Use a smaller amount')

            const fieldRefusal = 'Must be less than or equal to 9007199254740991.'
            await refuseSettingsPatch(page, {
                code: 400,
                message: 'Failed to update record.',
                data: {
                    threshold_1099: {
                        code: 'validation_max_less_equal_than_required',
                        message: fieldRefusal,
                    },
                },
            })
            await threshold.fill('1234.5')
            await save.click()
            await expect(underInput).toContainText(fieldRefusal)
            await expect(summary.filter({ hasText: fieldRefusal })).toHaveCount(0)
            await expect(
                page.getByTestId('toast-card').filter({ hasText: fieldRefusal })
            ).toHaveCount(0)
            await page.unrouteAll({ behavior: 'wait' })

            const rootRefusal = 'Books cannot save the threshold right now.'
            await refuseSettingsPatch(page, { code: 400, message: rootRefusal, data: {} })
            await save.click()
            await expect(summary).toContainText(rootRefusal)
            await page.unrouteAll({ behavior: 'wait' })

            await save.click()
            await expectSaved(page)
            await expect(threshold).toHaveValue('1,234.50')
            await expect(save).toBeDisabled()

            await page.setViewportSize(PHONE)
            await id(page, 'books-settings-back').click()
            const row = id(page, 'books-settings-section-form-1099')
            await expect(row).toContainText('1099s')
            await expect(row).toContainText(
                /Threshold \$1,234\.50 · (No accounts mapped|1 account mapped|\d+ accounts mapped)/
            )
            await page.setViewportSize(DESKTOP)
        } finally {
            await runRestores([
                () => page.unrouteAll({ behavior: 'wait' }),
                async () => {
                    await page.setViewportSize(DESKTOP)
                    await pressBooksNav(page, 'settings')
                    await expect(id(page, 'books-settings')).toBeVisible()
                    await openRailSection(page, 'form-1099')
                    await expect(threshold).toBeVisible()
                    await threshold.fill(start)
                    await expect(threshold).toHaveValue(start)
                    // Save stays disabled when the stored value is still `start`: nothing
                    // was saved, so there is nothing to restore.
                    if (!(await save.isEnabled())) return
                    const answered = settingsPatchAnswered(page)
                    await save.click()
                    expect((await answered).status()).toBe(200)
                },
            ])
        }
    })

    // The seeded admin is a writer, so read-only 1099s are shown to the collaborator at
    // read_only; their access level is put back from the admin's Access section.
    test('a read-only member sees 1099s without edit controls (collaborator level)', async ({
        page,
    }) => {
        await openSettings(page)
        const started = await collaboratorLevel(page)

        try {
            await setCollaboratorLevel(page, 'read_only')
            const reader = await signInAsCollaborator(page)
            try {
                const view = reader.page
                await navigateToPackage(view, 'books')
                await pressBooksNav(view, 'settings')
                await id(view, 'books-settings-section-form-1099').click()

                await expect(id(view, 'books-1099-threshold-value')).toHaveText(/^\$[\d,]+\.\d{2}$/)
                await expect(view.getByTestId('books-1099-threshold')).toHaveCount(0)

                await expect
                    .poll(() => view.locator('[data-testid^="books-1099-box-text-"]').count())
                    .toBeGreaterThan(0)
                await expect(id(view, 'books-1099-accounts')).toContainText('MISC 1 · Rents')
                await expect(view.locator('[data-testid^="books-1099-box-select-"]')).toHaveCount(0)

                await expect(id(view, 'books-1099-vendor-last-four-vendkeystonel01')).toHaveText(
                    '•••2741'
                )
            } finally {
                await reader.close()
            }
        } finally {
            await runRestores([() => setCollaboratorLevel(page, started)])
        }
    })
})

// Preview PDF is offered to every Books reader, not only to a user who can write. It changes
// the shared collaborator's access level (put back afterwards), so its title ends in
// "(collaborator level)" and it runs in the one-worker `books-access-level` project
// (playwright.config.ts) with every other test that changes that level or signs in as the
// collaborator.
test.describe('pdf-preview: a read-only member', () => {
    test('can preview the sample invoice (collaborator level)', async ({ page }) => {
        await openSettings(page)
        const started = await collaboratorLevel(page)

        try {
            await setCollaboratorLevel(page, 'read_only')
            const reader = await signInAsCollaborator(page)
            try {
                const view = reader.page
                await navigateToPackage(view, 'books')
                await pressBooksNav(view, 'settings')
                await expect(id(view, 'books-settings')).toBeVisible()
                await expect(id(view, 'books-settings-save')).toHaveCount(0)

                const button = id(view, 'books-settings-preview-pdf')
                await expect(button).toBeVisible()
                await expect(button).toBeEnabled()
                const download = view.waitForEvent('download')
                await button.click()
                const file = await download
                expect(file.suggestedFilename()).toBe('sample-invoice.pdf')
                const pdf = await readFile(await file.path())
                expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-')
                await expect(button).toBeEnabled()
            } finally {
                await reader.close()
            }
        } finally {
            await runRestores([() => setCollaboratorLevel(page, started)])
        }
    })
})

async function openCompanySettings(page: Page) {
    await openSettings(page)
    await openRailSection(page, 'numbering')
    await openRailSection(page, 'company')
}

// SEEDED BY A SUPERUSER WRITE. The two setup wizard describes below need a book whose setup
// is not finished, and the wizard flow finishes it on the shared database. The app has no
// way back to an unfinished book: only a fresh seed has one, so a second run on the same
// database cannot reach that state through the UI. The human approved this exception for
// these two tests (2026-11-19). Before each of them a superuser client (superuser-seed.ts)
// sets the settings row's setup_completed and setup_started back to false; the wizard itself
// is then driven through the UI. What this therefore does NOT cover: how a book becomes
// unfinished, and any change of an unfinished book's other settings, since the reset writes
// only the two setup markers.
async function resetSetupToUnfinished() {
    const pb = await superuserClient()
    await pb
        .collection('books_settings')
        .update(SETTINGS_ROW_ID, { setup_completed: false, setup_started: false })
}

// This test shares the one books_settings row with the finishing flow below, so it runs
// before it. It never completes setup. It saves the address, the Company field it owns, with
// a value unique to this run; the business name it reads is seeded and no test changes it.
test.describe('books-settings: setup wizard resume after a Settings save', () => {
    test.beforeEach(resetSetupToUnfinished)

    test('a Company save from Settings does not make the setup wizard resume at Part 4', async ({
        page,
    }) => {
        await openCompanySettings(page)
        const name = id(page, 'books-settings-company-business-name')
        await expect(name).not.toHaveValue('')
        const businessName = await name.inputValue()
        await id(page, 'books-settings-company-address').fill(uniqueName('E2E Wizard Resume St'))
        await id(page, 'books-settings-save').click()
        await expectSaved(page)

        await pressBooksNav(page, 'lists')
        await id(page, 'books-setup-card').click()
        await page.setViewportSize(DESKTOP)
        await expect(page.getByTestId('books-setup-part-label')).toHaveText('Part 1 of 4')
        await expect(page.getByTestId('books-setup-business-name')).toHaveValue(businessName)
        await expect(page.getByTestId('books-setup-populated')).toHaveCount(0)
    })
})

// The e2e database is shared and finishing completes setup, so the whole flow is one
// test that mutates it once; resetSetupToUnfinished gives each run an unfinished book. The
// seeded book already has accounts and the seed has no non-admin Books user or empty book,
// so the fresh-chart, creating, error and non-admin parts are covered by the hook tests,
// not here. Finishing saves the business name, which other spec files read on other
// workers: the test types the seeded name back after the refusal, so the save leaves it.
test.describe('books-settings: setup wizard flow', () => {
    test.beforeEach(resetSetupToUnfinished)

    test('walks Business, Ownership, Inventory costing and the populated-book notice, then finishes', async ({
        page,
    }) => {
        await login(page)
        await navigateToPackage(page, 'books')
        await page.getByTestId('books-setup-card').click()
        // The wizard runs in the book of its URL (Q55).
        await expect(page).toHaveURL(bookUrl('setup$'))

        const partLabel = page.getByTestId('books-setup-part-label')
        const businessName = page.getByTestId('books-setup-business-name')
        const month = page.getByTestId('books-setup-month')
        const next = page.getByTestId('setup-continue')
        const back = page.getByTestId('setup-back')

        await expect(partLabel).toHaveText('Part 1 of 4')
        await expect(businessName).not.toHaveValue('')
        const seededName = await businessName.inputValue()

        await businessName.fill('')
        await next.click()
        await expect(page.getByText('Enter the legal business name')).toBeVisible()
        await expect(partLabel).toHaveText('Part 1 of 4')
        await expect(page.getByTestId('books-setup-ownership-owners')).toHaveCount(0)

        await businessName.fill(seededName)
        await month.click()
        await page.getByTestId('books-setup-month-7').click()
        await expect(month).toContainText('July')
        await next.click()

        await expect(partLabel).toHaveText('Part 2 of 4')
        await page.getByTestId('books-setup-ownership-corporation').click()
        await expect(page.getByTestId('books-setup-ownership-corporation')).toHaveClass(
            /border-primary/
        )

        await back.click()
        await expect(partLabel).toHaveText('Part 1 of 4')
        await expect(businessName).toHaveValue(seededName)
        await expect(month).toContainText('July')

        await next.click()
        await expect(partLabel).toHaveText('Part 2 of 4')
        await expect(page.getByTestId('books-setup-ownership-corporation')).toHaveClass(
            /border-primary/
        )
        await next.click()

        // The costing part asks FIFO or average cost. The database is shared: when a spec
        // on another worker has posted the first inventory transaction, the part shows the
        // locked method as text instead. The test picks no method, so the finish below
        // saves the method the book already has (the unit test of useBooksSetup pins that a
        // locked method is never written).
        await expect(partLabel).toHaveText('Part 3 of 4')
        const costing = page.getByTestId('books-setup-costing')
        await expect(costing).toContainText('How do you cost your inventory?')
        const cards = page.getByTestId('books-setup-costing-fifo')
        const locked = page.getByTestId('books-setup-costing-locked')
        await expect(cards.or(locked)).toBeVisible()
        // Another worker can post the first inventory transaction between the read of the
        // branch and its checks; the block then runs again on the other branch.
        await expect(async () => {
            if (await cards.isVisible()) {
                await expect(page.getByTestId('books-setup-costing-average')).toBeVisible({
                    timeout: 1_000,
                })
                await expect(costing.getByRole('radio')).toHaveCount(2, { timeout: 1_000 })
            } else {
                await expect(locked).toContainText(
                    /^(FIFO \(first in, first out\)|Average cost)\s*The costing method cannot change after the first inventory transaction posts\.$/,
                    { timeout: 1_000 }
                )
            }
            // A bound, so a real defect reports its assertion, not the test timeout.
        }).toPass({ timeout: 10_000 })
        await next.click()
        await expect(page.getByTestId('books-setup-populated')).toBeVisible()
        await expect(partLabel).toHaveText('Part 4 of 4')

        await page.setViewportSize(PHONE)
        await back.click()
        await expect(partLabel).toHaveText('Part 3 of 4')
        await expect(costing).toBeVisible()
        await back.click()
        await expect(partLabel).toHaveText('Part 2 of 4')
        await expect(page.getByTestId('books-setup-ownership-corporation')).toHaveClass(
            /border-primary/
        )
        await next.click()
        await expect(costing).toBeVisible()
        await next.click()
        await expect(page.getByTestId('books-setup-populated')).toBeVisible()

        await next.click()
        await expect(page.getByTestId('books-setup-done')).toBeVisible()

        await page.setViewportSize(DESKTOP)
        await page.getByTestId('books-setup-open-chart').click()
        await expect(page).toHaveURL(bookUrl('accounts$'))
        await pressBooksNav(page, 'lists')
        await expect(page.getByTestId('books-setup-card')).toHaveCount(0)

        // The wizard saved to the book of its URL: that book's Accounting settings hold the
        // July start month, which only the wizard writes (the afterEach puts back January).
        await pressBooksNav(page, 'settings')
        await expect(id(page, 'books-settings')).toBeVisible()
        await openRailSection(page, 'accounting')
        await expect(id(page, 'books-settings-fiscal-month')).toContainText('July')
    })

    // Finishing saves fiscal start month July on the shared DB, and other specs read the fiscal
    // year, so it goes back to January through Settings. An afterEach hook runs when the test
    // fails or times out too, and Playwright reports a hook error next to the test's own error
    // instead of in its place.
    test.afterEach(async ({ page }) => {
        await restoreJanuaryFiscalStart(page)
    })
})

// The Books settings screen or one of its sections, in the e2e book.
const SETTINGS_URL = bookUrl('settings(/[a-z0-9-]+)?$')

const MONTH_NAME =
    /January|February|March|April|May|June|July|August|September|October|November|December/

// Puts the fiscal start month back to January through Settings, when the wizard saved another.
async function restoreJanuaryFiscalStart(page: Page) {
    await page.setViewportSize({ width: 1280, height: 800 })
    await waitForBooksLanding(page)
    // On a Settings screen, a Settings press pushes a second one over it, and a rail click
    // can land on the covered screen before it hides. Use the rail of the shown one instead.
    if (!SETTINGS_URL.test(page.url())) {
        await pressBooksNav(page, 'settings')
        await expect(id(page, 'books-settings')).toBeVisible()
    }
    await openRailSection(page, 'accounting')
    const month = id(page, 'books-settings-fiscal-month')
    await expect(month).toContainText(MONTH_NAME)
    if ((await month.innerText()).includes('January')) return
    await pickMenuItem(page, 'books-settings-fiscal-month', 'books-settings-fiscal-month-1')
    await id(page, 'books-settings-fiscal-save').click()
    await expectSaved(page)
    await expect(month).toContainText('January')
}
