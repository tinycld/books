import type { Locator, Page, Route } from '@playwright/test'
import { expect } from '@playwright/test'
import { login, navigateToPackage } from '@tinycld/core/e2e-helpers'
import type { ScreenshotPlan } from '@tinycld/package-scripts/help-screenshots'
import { ADJUSTMENT_IDS, BIN_IDS } from '../tinycld/books/lib/inventory-adjust-fixture'
import {
    LOW_STOCK_SEVEN,
    LOW_STOCK_TEXTS,
    type LowStockRow,
} from '../tinycld/books/lib/inventory-reports-fixture'
import { RECONCILIATION_REPORT_SEED } from '../tinycld/books/lib/reconciliation-report-fixture'

// Only screens that are not obvious get a picture. The navigation overview,
// settings and the setup wizard are self-explanatory or run once.

// The table scroller fills the page, so its screenshot has blank space under the
// last row. Shrink the viewport by exactly that space so the shot ends at the content.
async function fitToContent(page: Page, table: Locator, lastRow: Locator) {
    const tableBox = await table.boundingBox()
    const rowBox = await lastRow.boundingBox()
    const viewport = page.viewportSize()
    if (!tableBox || !rowBox || !viewport) throw new Error('cannot measure the table')
    const spare = tableBox.y + tableBox.height - (rowBox.y + rowBox.height)
    await page.setViewportSize({
        width: viewport.width,
        height: viewport.height - Math.floor(spare),
    })
}

async function openChartOfAccounts(page: Page) {
    await navigateToPackage(page, 'books')
    const item = page.getByTestId('books-nav-accounts')
    await item.click()
    await expect(page.getByTestId('account-search')).toBeVisible()
    await expect(page.locator('[data-testid^="account-row-"]').first()).toBeVisible()
}

async function openDashboardForHelp(page: Page) {
    await navigateToPackage(page, 'books')
    await page.getByTestId('books-nav-dashboard').click()
    // Amounts draw masked until the preference loads, so wait for a real figure.
    await expect(
        page.getByTestId('dashboard-invoices-unpaid').filter({ visible: true })
    ).toHaveText(/\d\.\d{2}/)
    // The page scrolls, so the grid runs past the viewport: grow the viewport to the grid's
    // bottom edge so the shot holds every card whole.
    const grid = page.getByTestId('dashboard-grid').filter({ visible: true })
    await expect(grid.getByTestId('dashboard-sales-report')).toBeVisible()
    // Low stock is drawn only after its own read lands; the seeded book has low items.
    await expect(grid.getByTestId('low-stock-count')).toBeVisible()
    const box = await grid.boundingBox()
    const viewport = page.viewportSize()
    if (!box || !viewport) throw new Error('cannot measure the dashboard grid')
    const bottom = Math.ceil(box.y + box.height) + 24
    if (bottom > viewport.height) {
        await page.setViewportSize({ width: viewport.width, height: bottom })
    }
}

async function openFittedChart(page: Page) {
    await openChartOfAccounts(page)
    await fitToContent(
        page,
        page.getByTestId('account-table'),
        page.locator('[data-testid^="account-row-"]').last()
    )
}

async function openBusinessCheckingRegister(page: Page) {
    await openChartOfAccounts(page)
    const row = page
        .locator('[data-testid^="account-row-"]')
        .filter({ hasText: 'Business Checking' })
    await row.locator('[data-testid^="account-menu-"]').click()
    await page.getByRole('menuitem', { name: 'View register', exact: true }).click()
    await expect(page.getByTestId('register-table')).toBeVisible()
    await expect(page.getByTestId('register-loading')).toHaveCount(0)
    await fitToContent(
        page,
        page.getByTestId('register-table'),
        page.getByTestId('register-opening-row')
    )
}

// The seeded 1000 Business Checking connection holds the seeded statement files.
async function selectCheckingForShot(page: Page) {
    await navigateToPackage(page, 'books')
    await page.getByTestId('books-nav-banking').click()
    const checking = page
        .getByTestId('bank-strip')
        .locator('[data-testid^="bank-card-"]')
        .filter({ has: page.getByText('1000 Business Checking', { exact: true }) })
    await checking.click()
    await expect(checking).toHaveAttribute('aria-selected', 'true')
}

// The seeded checking-2026-10.ofx left nine transactions for review on 1000 Business
// Checking (fifteen lines, four excluded, one matched and one categorized by the seed); the
// page opens on For review.
async function openBankReviewForShot(page: Page) {
    await selectCheckingForShot(page)
    await expect(page.getByTestId('bank-tab-body-review')).toBeVisible()
    await expect(
        page.locator('[data-testid="bank-review-table-rows"] [data-testid^="bank-review-row-"]')
    ).toHaveCount(9)
}

// The seeded PACIFIC POWER AUTOPAY row of 1000 Business Checking has one suggestion
// (seed.ts REVIEW_SEED_ENTRIES), so the For review row shows its check and suggestion.
const PACIFIC_POWER = 'PACIFIC POWER AUTOPAY'

function pacificPowerRow(page: Page) {
    return page
        .locator('[data-testid="bank-review-table-rows"] [data-testid^="bank-review-row-"]')
        .filter({ has: page.getByText(PACIFIC_POWER, { exact: true }) })
}

// A viewport tall enough for the nine rows, then fitted to the last one, so the shot holds
// the PACIFIC POWER AUTOPAY row with its mark.
async function openBankMatchListForShot(page: Page) {
    const viewport = page.viewportSize()
    if (!viewport) throw new Error('no viewport')
    await page.setViewportSize({ width: viewport.width, height: 1300 })
    await openBankReviewForShot(page)
    const row = pacificPowerRow(page)
    await expect(row.locator('[data-testid^="bank-review-suggestion-"]')).toBeVisible()
    await fitToContent(
        page,
        page.getByTestId('bank-review-table'),
        page
            .locator('[data-testid="bank-review-table-rows"] [data-testid^="bank-review-row-"]')
            .last()
    )
}

// The row's drawer, with the Match section and its one suggestion checked.
async function openBankMatchDrawerForShot(page: Page) {
    await openBankMatchListForShot(page)
    await pacificPowerRow(page).getByText(PACIFIC_POWER, { exact: true }).click()
    await expect(page.getByTestId('bank-match-section')).toBeVisible()
    await expect(page.locator('[data-testid^="bank-match-option-"]')).toHaveCount(1)
    await expect(page.getByTestId('bank-match-submit')).toBeEnabled()
}

// The seeded AMAZON MARKETPLACE row of 1000 Business Checking fits no Books transaction,
// so its drawer opens on the Categorize way.
const AMAZON = 'AMAZON MARKETPLACE'

async function openBankCategorizeForShot(page: Page) {
    await openBankReviewForShot(page)
    await page
        .locator('[data-testid="bank-review-table-rows"] [data-testid^="bank-review-row-"]')
        .filter({ has: page.getByText(AMAZON, { exact: true }) })
        .getByText(AMAZON, { exact: true })
        .click()
    await expect(page.getByTestId('bank-cat-section')).toBeVisible()
    await expect(page.getByTestId('bank-cat-account-0')).toBeVisible()
}

// The same drawer after Split: two line cards and the totals line.
async function openBankSplitForShot(page: Page) {
    await openBankCategorizeForShot(page)
    await page.getByTestId('bank-cat-split').click()
    await expect(page.getByTestId('bank-cat-line-1')).toBeVisible()
    await expect(page.getByTestId('bank-cat-totals')).toBeVisible()
}

// The seed categorizes DROPBOX BUSINESS to 6200 Software Subscriptions, so its Reviewed
// drawer shows Added to Books.
const DROPBOX = 'DROPBOX BUSINESS'

async function openBankAddedForShot(page: Page) {
    await selectCheckingForShot(page)
    await page.getByTestId('bank-tabs-reviewed').click()
    const body = page.getByTestId('bank-tab-body-reviewed')
    await expect(body).toBeVisible()
    await body
        .locator('[data-testid^="bank-review-row-"]')
        .filter({ has: page.getByText(DROPBOX, { exact: true }) })
        .getByText(DROPBOX, { exact: true })
        .click()
    await expect(page.getByTestId('bank-added-section')).toBeVisible()
    await expect(page.getByTestId('bank-added-by')).toBeVisible()
}

async function openBankingForShot(page: Page) {
    await selectCheckingForShot(page)
    // The upload area and the file list live in the panel's Files tab.
    await page.getByTestId('bank-tabs-files').click()
    await expect(page.getByTestId('bank-tab-body-files')).toBeVisible()
    await expect(page.getByTestId('bank-files')).toBeVisible()
}

// The seeded checking-2026-09.csv waits to import on 1000 Business Checking: its import
// opens on Map columns. Nothing is imported.
async function openBankImportForShot(page: Page) {
    await openBankingForShot(page)
    const row = page
        .locator('[data-testid^="bank-file-"]')
        .filter({ has: page.getByText('checking-2026-09.csv', { exact: true }) })
        .first()
    await row.locator('[data-testid^="bank-file-import-"]').click()
    await expect(page.getByTestId('bank-import-map')).toBeVisible()
}

// The seeded Harborview Kitchen holds the two seeded statements (seed.ts): its page on the
// Statements tab, with both rows shown.
async function openStatementsTabForShot(page: Page) {
    await navigateToPackage(page, 'books')
    await page.getByTestId('books-nav-lists').click()
    await page.getByTestId('books-list-card-customers').filter({ visible: true }).click()
    const list = page.getByTestId('customers-list').filter({ visible: true })
    await expect(list).toBeVisible()
    const search = page.getByTestId('customers-search').filter({ visible: true })
    await search.fill('Harborview Kitchen')
    await expect(list).not.toHaveAttribute('aria-busy', 'true')
    await list
        .locator('[data-testid^="customer-row-"]')
        .filter({ has: page.getByText('Harborview Kitchen', { exact: true }) })
        .click()
    await page.getByTestId('customer-tab-statements').click()
    const tab = page.getByTestId('customer-statements')
    await expect(tab).toBeVisible()
    await expect(tab.locator('[data-testid^="statement-row-menu-"]')).toHaveCount(2)
}

// The seed reconciles two entries of 1010 Business Savings (statement of Aug 31, 2026) and
// leaves a reconciliation in progress on it (RECONCILE_SEED in lib/reconcile-fixture.ts).
const SAVINGS = '1010 Business Savings'

async function openReconcileForShot(page: Page) {
    await openSavingsRow(page)
}

async function openSavingsRow(page: Page) {
    await navigateToPackage(page, 'books')
    const item = page.getByTestId('books-nav-reconcile')
    await item.click()
    await expect(page.getByTestId('reconcile-accounts-table')).toBeVisible()
    const row = savingsRow(page)
    await expect(row).toBeVisible()
    return row
}

function savingsRow(page: Page) {
    return page
        .locator('[data-testid^="reconcile-account-"]')
        .filter({ has: page.getByText(SAVINGS, { exact: true }), visible: true })
}

// The work screen of the seeded reconciliation in progress on 1010 Business Savings.
async function openReconcileWorkForShot(page: Page) {
    const row = await openSavingsRow(page)
    await row.locator('[data-testid^="reconcile-resume-"]').click()
    await expect(page.getByTestId('reconcile-screen')).toBeVisible()
    await expect(page.getByTestId('reconcile-summary')).toBeVisible()
    await expect(page.locator('[data-testid^="reconcile-row-"]').first()).toBeVisible()
}

// The finished summary of the seeded statement of Aug 31, 2026, from its Reconciled through
// link.
async function openReconcileFinishedForShot(page: Page) {
    const row = await openSavingsRow(page)
    await row.locator('[data-testid^="reconcile-through-"]').click()
    await expect(page.getByTestId('reconcile-finished')).toBeVisible()
}

// The History tab of Reconcile at 1280, as the seeded admin.
async function openReconcileHistoryForShot(page: Page) {
    const viewport = page.viewportSize()
    await page.setViewportSize({ width: 1280, height: viewport?.height ?? 800 })
    await openSavingsRow(page)
    await page.getByTestId('reconcile-tab-history').filter({ visible: true }).click()
    await expect(page.getByTestId('reconcile-history-table')).toBeVisible()
    await expect(seededHistoryRow(page)).toBeVisible()
}

// The seeded statement of Aug 31, 2026 of 2100 Company Card, the latest of its account.
function seededHistoryRow(page: Page) {
    return page
        .getByTestId(`reconcile-history-row-${RECONCILIATION_REPORT_SEED.latest.id}`)
        .filter({ visible: true })
}

// The Reconciliation Report of that statement, from its View report link.
async function openReconciliationReportForShot(page: Page) {
    await openReconcileHistoryForShot(page)
    await page
        .getByTestId(`reconcile-history-report-${RECONCILIATION_REPORT_SEED.latest.id}`)
        .filter({ visible: true })
        .click()
    await expect(page.getByTestId('report-screen')).toBeVisible()
}

// The undo dialog of that statement, from its finished summary's More menu.
async function openReconcileUndoForShot(page: Page) {
    await openReconcileHistoryForShot(page)
    await seededHistoryRow(page).click()
    await expect(page.getByTestId('reconcile-finished').filter({ visible: true })).toBeVisible()
    await page.getByTestId('reconcile-finished-more').filter({ visible: true }).click()
    await page.getByTestId('reconcile-menu-undo').filter({ visible: true }).click()
    await expect(page.getByTestId('reconcile-undo-text').filter({ visible: true })).toBeVisible()
}

// A tab of Products and services (Inventory adjustments, Bin locations), from the Lists hub.
async function openInventoryTabForShot(page: Page, tab: string) {
    await navigateToPackage(page, 'books')
    await page.getByTestId('books-nav-lists').filter({ visible: true }).click()
    await page.getByTestId('books-list-card-products').filter({ visible: true }).click()
    const button = page.getByRole('tab', { name: tab, exact: true }).filter({ visible: true })
    await button.click()
    await expect(button).toHaveAttribute('aria-selected', 'true')
}

// The seeded posted adjustment (a decrease in a bin and an increase at a cost), in its read
// view with the posted value of each line.
async function openPostedAdjustmentForShot(page: Page) {
    await openInventoryTabForShot(page, 'Inventory adjustments')
    await page
        .getByTestId(`inventory-adjustments-row-${ADJUSTMENT_IDS.posted}`)
        .filter({ visible: true })
        .click()
    await expect(
        page.getByTestId('inventory-adjustment-read').filter({ visible: true })
    ).toBeVisible()
    await expect(
        page.getByTestId('inventory-adjustment-badge').filter({ visible: true })
    ).toHaveText('Posted')
}

// The seeded active bin locations, with the Count sheet button of the toolbar.
async function openBinsForShot(page: Page) {
    await openInventoryTabForShot(page, 'Bin locations')
    const list = page.getByTestId('bins-list').filter({ visible: true })
    await expect(list).not.toHaveAttribute('aria-busy', 'true')
    await expect(list.getByTestId(`bins-row-${BIN_IDS.aisle3}`)).toBeVisible()
    await expect(page.getByTestId('bins-count-sheet').filter({ visible: true })).toBeVisible()
}

// ---- The Low stock widget (inventory-reports spec §3.5) ----
// Each state is reached by faking the widget's two reads of books_products, as
// tests/e2e/low-stock-widget.spec.ts does: the low, active items (its filter names
// `low_stock`) and the one-row read of an active Inventory item (its filter names
// `inventory`).

const PRODUCTS_RECORDS = '/api/collections/books_products/records'

// What a fake answers to one read: the server, no row, or the rows given.
type ProductsAnswer = 'pass' | 'empty' | readonly object[]

interface ProductsAnswers {
    low: ProductsAnswer
    inventory: ProductsAnswer
    other?: ProductsAnswer
}

function lowRecord(row: LowStockRow) {
    return {
        collectionId: 'books_products',
        collectionName: 'books_products',
        type: 'inventory',
        code: '',
        inactive: false,
        low_stock: true,
        ...row,
    }
}

function listBody(url: string, items: readonly object[]) {
    const perPage = Number(new URL(url).searchParams.get('perPage') ?? 500)
    return { page: 1, perPage, totalItems: items.length, totalPages: 1, items }
}

function answerFor(url: string, answers: ProductsAnswers): ProductsAnswer {
    const filter = new URL(url).searchParams.get('filter') ?? ''
    if (filter.includes('low_stock')) return answers.low
    if (filter.includes('inventory')) return answers.inventory
    return answers.other ?? 'pass'
}

async function answerRead(route: Route, given: ProductsAnswer) {
    const url = route.request().url()
    if (given === 'pass') return route.fallback()
    if (given === 'empty') return route.fulfill({ json: listBody(url, []) })
    return route.fulfill({ json: listBody(url, given) })
}

/**
 * Cuts realtime (no event refills the store), answers the dashboard preference with the
 * default arrangement, and answers each read of books_products by `answers`. The harness has
 * logged in already, so the app loads again (login's own first load) to read through the
 * fakes from an empty store, then opens the Dashboard.
 */
async function openFakedDashboardForShot(page: Page, answers: ProductsAnswers) {
    await page.route('**/api/realtime*', route => route.abort())
    await page.route('**/api/collections/user_preferences/records**', async route => {
        const filter = new URL(route.request().url()).searchParams.get('filter') ?? ''
        if (route.request().method() !== 'GET' || !filter.includes('dashboard')) {
            await route.fallback()
            return
        }
        await route.fulfill({ json: listBody(route.request().url(), []) })
    })
    await page.route(`**${PRODUCTS_RECORDS}*`, async route => {
        if (route.request().method() !== 'GET') {
            await route.fallback()
            return
        }
        await answerRead(route, answerFor(route.request().url(), answers))
    })
    await login(page)
    await navigateToPackage(page, 'books')
    await page.getByTestId('books-nav-dashboard').filter({ visible: true }).click()
    await expect(page.getByTestId('dashboard-screen').filter({ visible: true })).toBeVisible()
}

function lowStockCard(page: Page): Locator {
    return page
        .getByTestId('dashboard-screen')
        .filter({ visible: true })
        .getByTestId('dashboard-widget-lowStock')
}

// Seven low items: the count, the five rows furthest below, "2 more items", the two links.
async function openLowStockSevenForShot(page: Page) {
    await openFakedDashboardForShot(page, {
        low: LOW_STOCK_SEVEN.map(lowRecord),
        // The store keeps one row per id: the Inventory read must agree with the low read.
        inventory: LOW_STOCK_SEVEN.map(lowRecord),
        // Real rows that other reads file (the last Books screen) would show in the low query.
        other: 'empty',
    })
    await expect(lowStockCard(page).getByTestId('low-stock-count')).toHaveText('7')
    await expect(lowStockCard(page).getByTestId('low-stock-more')).toBeVisible()
}

// No Inventory item: the grid leaves the widget out; Customize names it with its note.
async function openLowStockCustomizeForShot(page: Page) {
    await openFakedDashboardForShot(page, { low: 'empty', inventory: 'empty', other: 'empty' })
    const screen = page.getByTestId('dashboard-screen').filter({ visible: true })
    await expect(screen.getByTestId('dashboard-widget-invoices')).toBeVisible()
    await screen.getByTestId('dashboard-customize').click()
    await expect(screen.getByTestId('dashboard-edit-note-lowStock')).toHaveText(
        LOW_STOCK_TEXTS.customizeNote
    )
}

const LOW_STOCK_CARD = '[data-testid="dashboard-widget-lowStock"]'

export default {
    'inventory-reports': [
        { name: 'inventory-reports-1', setup: openLowStockSevenForShot, target: LOW_STOCK_CARD },
        {
            name: 'inventory-reports-4',
            setup: openLowStockCustomizeForShot,
            target: '[data-testid="dashboard-edit-list"]',
        },
    ],
    'inventory-adjustments': [
        {
            name: 'inventory-adjustments-1',
            setup: openPostedAdjustmentForShot,
            target: '[data-testid="inventory-adjustment-read"]',
        },
    ],
    'bin-locations': [
        {
            name: 'bin-locations-1',
            setup: openBinsForShot,
            // The list frame: its header holds the Count sheet button and its toolbar the
            // search field, as the topic's alt text says.
            target: '[data-testid="bins-list"]',
        },
    ],
    dashboard: [
        {
            name: 'dashboard-1',
            setup: openDashboardForHelp,
            target: '[data-testid="dashboard-grid"]',
        },
    ],
    'chart-of-accounts': [
        {
            name: 'chart-of-accounts-1',
            setup: openFittedChart,
            target: '[data-testid="account-table"]',
        },
    ],
    'account-register': [
        {
            name: 'account-register-1',
            setup: openBusinessCheckingRegister,
            target: '[data-testid="register-table"]',
        },
    ],
    banking: [
        {
            name: 'banking-1',
            setup: openBankingForShot,
            target: '[data-testid="banking-screen"]',
        },
    ],
    'bank-review': [
        {
            name: 'bank-review-1',
            setup: openBankReviewForShot,
            target: '[data-testid="banking-screen"]',
        },
    ],
    'bank-match': [
        {
            name: 'bank-match-1',
            setup: openBankMatchListForShot,
            target: '[data-testid="banking-screen"]',
        },
        {
            name: 'bank-match-2',
            setup: openBankMatchDrawerForShot,
            target: '[data-testid="bank-txn-drawer"]',
        },
    ],
    'bank-categorize': [
        {
            name: 'bank-categorize-1',
            setup: openBankCategorizeForShot,
            target: '[data-testid="bank-txn-drawer"]',
        },
        {
            name: 'bank-categorize-2',
            setup: openBankSplitForShot,
            target: '[data-testid="bank-txn-drawer"]',
        },
        {
            name: 'bank-categorize-3',
            setup: openBankAddedForShot,
            target: '[data-testid="bank-txn-drawer"]',
        },
    ],
    'bank-import': [
        {
            name: 'bank-import-1',
            setup: openBankImportForShot,
            target: '[data-testid="bank-import-screen"]',
        },
    ],
    reconcile: [
        {
            name: 'reconcile-1',
            setup: openReconcileForShot,
            target: '[data-testid="reconcile-accounts-screen"]',
        },
        {
            name: 'reconcile-2',
            setup: openReconcileWorkForShot,
            target: '[data-testid="reconcile-screen"]',
        },
        {
            name: 'reconcile-3',
            setup: openReconcileFinishedForShot,
            target: '[data-testid="reconcile-screen"]',
        },
        {
            name: 'reconcile-4',
            setup: openReconcileHistoryForShot,
            target: '[data-testid="reconcile-history-screen"]',
        },
        {
            name: 'reconcile-5',
            setup: openReconciliationReportForShot,
            target: '[data-testid="report-screen"]',
        },
        {
            name: 'reconcile-6',
            setup: openReconcileUndoForShot,
            target: '[data-testid="reconcile-undo-dialog"]',
        },
    ],
    statements: [
        {
            name: 'statements-1',
            setup: openStatementsTabForShot,
            target: '[data-testid="customer-statements"]',
        },
    ],
} satisfies ScreenshotPlan
