import { expect, type Locator, type Page, type Route, test } from '@playwright/test'
import { login, navigateToPackage } from '@tinycld/core/e2e-helpers'
import {
    BUBBLE_MAILERS,
    LOW_STOCK_ONE,
    LOW_STOCK_SEVEN,
    LOW_STOCK_TEXTS,
    type LowStockRow,
    REPORT_ITEM_IDS,
    REPORT_ITEMS,
    STOCK_STATUS_TITLE,
} from '~/tinycld/books/lib/inventory-reports-fixture'
import { DESKTOP, PHONE } from './account-register-helpers'
import { bookUrl, inReadBook } from './book-path'
import {
    DEFAULT_ORDER,
    editRow,
    gridOrder,
    openCustomize,
    openDashboard,
    widget,
    withoutLowStock,
} from './dashboard-helpers'
import { runLanded } from './expenses-by-vendor-helpers'
import {
    itemPage,
    lowStockChip,
    makeInventoryItem,
    menuOption,
    openItem,
    openItemDetails,
    PRODUCT_URL,
    productPatched,
    setLowStockChip,
    shown,
} from './inventory-adjust-helpers'
import { productEntry, searchProducts } from './products-services-helpers'
import { openBooks, openBooksPage, uniqueName } from './record-form-helpers'
import { EMPTY_LIST } from './vendor-1099-helpers'

// The Low stock dashboard widget (inventory-reports spec §3.5, §3.6, §3.8), checkpoint 3.
//
// Shared state. The dashboard preference is one row of the one shared test user, and
// dashboard.spec.ts (another worker) changes it while this file runs. So every page here
// answers the dashboard preference read with no row (the default arrangement) and writes
// none; the test that writes the preference (Customize: hide, show, Reset to default) is in
// dashboard.spec.ts. Other specs leave low items of their own, so no test asserts an exact
// count of the seeded book: the named seeded rows (the mailers, the receipt paper roll) are
// present, or a test makes an item of its own. No test writes a seeded item.

const MAILERS_ID = REPORT_ITEM_IDS.mailers
const PAPER_ROLL_ID = REPORT_ITEM_IDS.paperRoll
function seededItem(id: string) {
    const item = REPORT_ITEMS.find(row => row.id === id)
    if (!item) throw new Error(`low-stock-widget: the item ${id} is not in the fixture`)
    return item
}

const LABELS = seededItem(REPORT_ITEM_IDS.labels)
const PAPER_ROLL = seededItem(PAPER_ROLL_ID)

// The Products and services list with the Low stock chip on (spec §3.6).
const LOW_LIST_URL = bookUrl('products\\?(?:[^#]*&)?low=1(?:[&#]|$)')
const LOW_PARAM = /[?&]low=1(?:[&#]|$)/

const PRODUCTS_RECORDS = '/api/collections/books_products/records'

// ---- Fakes (each installed before login) ----

async function cutRealtime(page: Page) {
    await page.route('**/api/realtime*', route => route.abort())
}

// The dashboard preference read answers no row, so the page draws the default arrangement
// whatever another worker saved; every other preference read continues.
async function fakeDefaultPrefs(page: Page) {
    await page.route('**/api/collections/user_preferences/records**', async route => {
        const filter = new URL(route.request().url()).searchParams.get('filter') ?? ''
        if (route.request().method() !== 'GET' || !filter.includes('dashboard')) {
            await route.fallback()
            return
        }
        await route.fulfill({ json: EMPTY_LIST })
    })
}

// The widget's two reads of books_products (spec §4 "Client reads"): the low, active items
// (its filter names `low_stock`) and the findOne of an active Inventory item (its filter
// names `inventory`).
type ProductsRead = 'low' | 'inventory' | 'other'

function readOf(url: string): ProductsRead {
    const filter = new URL(url).searchParams.get('filter') ?? ''
    if (filter.includes('low_stock')) return 'low'
    if (filter.includes('inventory')) return 'inventory'
    return 'other'
}

function isProductsRead(url: string, read: ProductsRead): boolean {
    return new URL(url).pathname === PRODUCTS_RECORDS && readOf(url) === read
}

// What a fake answers to one read: the server ('pass'), no row, the rows given, a 400 on
// each load (until `liftLow` for the low read), or nothing until `release`.
type Answer = 'pass' | 'empty' | 'fail' | 'hold' | readonly object[]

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

// The Inventory-item read's one row: an active Inventory item that is not low.
const INVENTORY_ROW = {
    ...LABELS,
    collectionId: 'books_products',
    collectionName: 'books_products',
}

const FAILURE = {
    status: 400,
    contentType: 'application/json',
    body: JSON.stringify({ status: 400, message: 'Something went wrong.', data: {} }),
}

function listBody(url: string, items: readonly object[]) {
    const perPage = Number(new URL(url).searchParams.get('perPage') ?? 500)
    return {
        page: 1,
        perPage,
        totalItems: items.length,
        totalPages: 1,
        items: inReadBook(url, items),
    }
}

/**
 * Install before login. Cuts realtime (no event refills the store), answers the dashboard
 * preference with the defaults, and answers each read of books_products by its `Answer`.
 * `inventoryRead` resolves when the Inventory-item read is answered; `release` lets a held
 * read through; `liftLow` sends each later low read on to the server (the other fakes stay).
 */
async function fakeProducts(
    page: Page,
    answers: { low: Answer; inventory: Answer; other?: Answer }
) {
    await cutRealtime(page)
    await fakeDefaultPrefs(page)
    let open = () => {}
    const released = new Promise<void>(resolve => {
        open = resolve
    })
    let low = answers.low
    const answer = async (route: Route, given: Answer) => {
        const url = route.request().url()
        if (given === 'pass') return route.fallback()
        if (given === 'empty') return route.fulfill({ json: listBody(url, []) })
        if (given === 'fail') return route.fulfill(FAILURE)
        if (given === 'hold') {
            await released
            return route.fallback()
        }
        return route.fulfill({ json: listBody(url, given) })
    }
    await page.route(`**${PRODUCTS_RECORDS}*`, async route => {
        if (route.request().method() !== 'GET') {
            await route.fallback()
            return
        }
        const read = readOf(route.request().url())
        const given =
            read === 'low' ? low : read === 'inventory' ? answers.inventory : answers.other
        await answer(route, given ?? 'pass')
    })
    const inventoryRead = page.waitForResponse(response =>
        isProductsRead(response.url(), 'inventory')
    )
    // A test that does not wait for the read closes the page under it.
    inventoryRead.catch(() => undefined)
    return {
        inventoryRead,
        release: async () => {
            open()
            await page.unrouteAll({ behavior: 'wait' })
        },
        liftLow: () => {
            low = 'pass'
        },
    }
}

// A new page of this context with `answers` installed before it logs in, on the dashboard.
async function openFakedDashboard(
    page: Page,
    answers: { low: Answer; inventory: Answer; other?: Answer }
) {
    let fake: Awaited<ReturnType<typeof fakeProducts>> | undefined
    const fresh = await openBooksPage(page, DESKTOP, async other => {
        fake = await fakeProducts(other, answers)
    })
    if (!fake) throw new Error('low-stock-widget: the fake was not installed')
    await openDashboard(fresh)
    return { fresh, ...fake }
}

// The real book on the dashboard at `size`, with the default arrangement and no realtime.
async function openRealDashboard(page: Page, size: { width: number; height: number }) {
    await cutRealtime(page)
    await fakeDefaultPrefs(page)
    await openBooks(page, size)
    await openDashboard(page)
}

// ---- Widget parts ----

function lowWidget(page: Page): Locator {
    return widget(page, 'lowStock')
}

function lowCount(page: Page): Locator {
    return lowWidget(page).getByTestId('low-stock-count')
}

function lowRow(page: Page, id: string): Locator {
    return lowWidget(page).getByTestId(`low-stock-row-${id}`)
}

const ROW_ID = /^low-stock-row-([a-z0-9]{15})$/

// The product ids of the widget's rows, top to bottom (a row's own parts are not rows).
async function lowRowIds(page: Page): Promise<string[]> {
    const ids = await lowWidget(page)
        .locator('[data-testid^="low-stock-row-"]')
        .evaluateAll(nodes =>
            nodes
                .map(node => ({
                    id: node.getAttribute('data-testid') ?? '',
                    top: node.getBoundingClientRect().top,
                }))
                .sort((a, b) => a.top - b.top)
                .map(row => row.id)
        )
    return ids.flatMap(id => ROW_ID.exec(id)?.[1] ?? [])
}

// The row of the widget whose name is `name`.
function lowRowNamed(page: Page, name: string): Locator {
    return lowWidget(page)
        .locator('[data-testid^="low-stock-row-"]')
        .filter({ has: page.getByText(name, { exact: true }) })
}

async function countOf(page: Page): Promise<number> {
    await expect(lowCount(page)).toHaveText(/^\d+$/)
    return Number(await lowCount(page).innerText())
}

test.describe('inventory-reports: low stock widget', () => {
    test('the widget is last, counts the low items in the warning tone, puts the mailers above the paper roll, and a row opens the item', async ({
        page,
    }) => {
        await openRealDashboard(page, DESKTOP)
        await expect(lowWidget(page)).toBeVisible()
        await expect.poll(() => gridOrder(page)).toEqual([...DEFAULT_ORDER])

        await expect(lowCount(page)).toHaveClass(/\btext-warning\b/)
        const count = await countOf(page)
        expect(count).toBeGreaterThanOrEqual(2)
        await expect.poll(async () => (await lowRowIds(page)).length).toBe(Math.min(count, 5))
        await expect(
            lowWidget(page).getByText(LOW_STOCK_TEXTS.figureMany, { exact: true })
        ).toBeVisible()

        // Source BUBBLE_MAILERS: 8 on hand, reorder point 25 (−17); the paper roll is −9.
        const mailers = lowRow(page, MAILERS_ID)
        await expect(mailers).toContainText(`${BUBBLE_MAILERS.quantity_on_hand} on hand`)
        await expect(mailers).toContainText(`Reorder at ${BUBBLE_MAILERS.reorder_point}`)
        await expect(lowRow(page, PAPER_ROLL_ID)).toBeVisible()
        await expect
            .poll(async () => {
                const ids = await lowRowIds(page)
                return (
                    ids.indexOf(MAILERS_ID) >= 0 &&
                    ids.indexOf(MAILERS_ID) < ids.indexOf(PAPER_ROLL_ID)
                )
            })
            .toBe(true)

        await mailers.click()
        await expect(page).toHaveURL(PRODUCT_URL)
        await expect(itemPage(page)).toBeVisible()
        await expect(shown(page, 'product-title')).toContainText(BUBBLE_MAILERS.name)
    })

    test('"View low stock items" opens the list with the chip on, which survives a product, clears on a press, and "Stock Status report" opens Low stock only', async ({
        page,
    }) => {
        await openRealDashboard(page, DESKTOP)
        await expect(lowWidget(page)).toBeVisible()

        const listLink = lowWidget(page).getByTestId('low-stock-list-link')
        await expect(listLink).toHaveText(LOW_STOCK_TEXTS.listLink)
        await listLink.click()
        await expect(page).toHaveURL(LOW_LIST_URL)
        await expect(shown(page, 'products-list')).toBeVisible()
        await expect(lowStockChip(page)).toHaveAttribute('aria-pressed', 'true')
        await expect(shown(page, 'products-list')).not.toHaveAttribute('aria-busy', 'true')
        await expect(productEntry(page, BUBBLE_MAILERS.name)).toHaveCount(1)
        await expect(productEntry(page, PAPER_ROLL.name)).toHaveCount(1)
        await expect(productEntry(page, LABELS.name)).toHaveCount(0)

        // Opening a product and closing it keeps the chip and the param.
        await productEntry(page, BUBBLE_MAILERS.name).click()
        await expect(page).toHaveURL(PRODUCT_URL)
        await expect(itemPage(page)).toBeVisible()
        await expect(page).toHaveURL(LOW_PARAM)
        await shown(page, 'product-back').click()
        await expect(page).toHaveURL(LOW_LIST_URL)
        await expect(lowStockChip(page)).toHaveAttribute('aria-pressed', 'true')

        // "roll" finds the paper roll and the labels; with the chip on only the paper roll.
        await searchProducts(page, 'roll')
        await expect(productEntry(page, PAPER_ROLL.name)).toHaveCount(1)
        await expect(productEntry(page, LABELS.name)).toHaveCount(0)
        await setLowStockChip(page, false)
        await expect(page).not.toHaveURL(LOW_PARAM)
        await expect(productEntry(page, LABELS.name)).toHaveCount(1)

        await openDashboard(page)
        const reportLink = lowWidget(page).getByTestId('low-stock-report-link')
        await expect(reportLink).toHaveText(LOW_STOCK_TEXTS.reportLink)
        const landed = runLanded(page, params => params.show === 'low')
        await reportLink.click()
        await landed
        await expect(page.getByTestId('report-table').filter({ visible: true })).toBeVisible()
        await expect(
            page.getByTestId('report-document-title').filter({ visible: true })
        ).toHaveText(STOCK_STATUS_TITLE)
        await expect(shown(page, 'report-param-show')).toContainText('Low stock only')
    })

    test('the widget follows its reads: no Inventory item, more than 5 low, none low, one low', async ({
        page,
    }) => {
        // (a) No Inventory item: not drawn; the Customize row says when it shows.
        const none = await openFakedDashboard(page, {
            low: 'empty',
            inventory: 'empty',
            other: 'empty',
        })
        // The Inventory-item read only asks whether one exists: it asks the server for one row.
        const inventoryResponse = await none.inventoryRead
        expect(
            new URL(inventoryResponse.url()).searchParams.get('perPage'),
            'the Inventory-item read asks for one row'
        ).toBe('1')
        await expect(widget(none.fresh, 'invoices')).toBeVisible()
        await expect.poll(() => gridOrder(none.fresh)).toEqual(withoutLowStock(DEFAULT_ORDER))
        await expect(lowWidget(none.fresh)).toHaveCount(0)
        await openCustomize(none.fresh)
        await expect(
            editRow(none.fresh, 'lowStock').getByTestId('dashboard-edit-note-lowStock')
        ).toHaveText(LOW_STOCK_TEXTS.customizeNote)
        await none.fresh.close()

        // (b) Seven low items: the count, 5 rows, the more row and its link, an On PO note.
        // Both reads file into the one store by id, so the Inventory read gives the same rows.
        // Its other reads pass: the list the "2 more items" press opens must have rows, or
        // its toolbar (and the chip) does not show; the page opens on the dashboard (a) left.
        const seven = await openFakedDashboard(page, {
            low: LOW_STOCK_SEVEN.map(lowRecord),
            inventory: LOW_STOCK_SEVEN.map(lowRecord),
        })
        await expect(lowCount(seven.fresh)).toHaveText('7')
        await expect.poll(async () => (await lowRowIds(seven.fresh)).length).toBe(5)
        await expect(lowRow(seven.fresh, MAILERS_ID)).toContainText(
            `Reorder at ${BUBBLE_MAILERS.reorder_point} · 50 on PO`
        )
        const more = lowWidget(seven.fresh).getByTestId('low-stock-more')
        await expect(more).toHaveText('2 more items')
        await more.click()
        await expect(seven.fresh).toHaveURL(LOW_LIST_URL)
        await expect(lowStockChip(seven.fresh)).toHaveAttribute('aria-pressed', 'true')
        await seven.fresh.close()

        // (c) An Inventory item and no low item: the text and both links, no figure.
        // In (c) and (d) every other books_products read answers no row: the page opens on
        // the last Books screen, whose reads file real rows into the same store.
        const noneLow = await openFakedDashboard(page, {
            low: 'empty',
            inventory: [INVENTORY_ROW],
            other: 'empty',
        })
        await expect(lowWidget(noneLow.fresh)).toContainText(LOW_STOCK_TEXTS.noneLow)
        await expect(lowWidget(noneLow.fresh).getByTestId('low-stock-report-link')).toBeVisible()
        await expect(lowWidget(noneLow.fresh).getByTestId('low-stock-list-link')).toBeVisible()
        await expect(lowCount(noneLow.fresh)).toHaveCount(0)
        await noneLow.fresh.close()

        // (d) One low item: the singular label.
        const one = await openFakedDashboard(page, {
            low: LOW_STOCK_ONE.map(lowRecord),
            inventory: [INVENTORY_ROW],
            other: 'empty',
        })
        await expect(lowCount(one.fresh)).toHaveText('1')
        await expect(
            lowWidget(one.fresh).getByText(LOW_STOCK_TEXTS.figureOne, { exact: true })
        ).toBeVisible()
        await one.fresh.close()
    })

    test('a new low item appears live and leaves when it is made inactive', async ({ page }) => {
        await openBooks(page, DESKTOP)
        // The dashboard, open before the item exists and never reloaded (realtime on).
        const dashboard = await openBooksPage(page, DESKTOP, fakeDefaultPrefs)
        await openDashboard(dashboard)
        await expect(lowWidget(dashboard)).toBeVisible()
        const before = await countOf(dashboard)

        // An Inventory item with 1 on hand and a reorder point of 500: far below, so it is in
        // the first 5 rows whatever other specs left.
        const name = uniqueName('E2E Low widget')
        await makeInventoryItem(page, { name, quantity: '1', value: '10.00' })
        await openItem(page, name)
        await openItemDetails(page)
        const reorder = itemPage(page).getByTestId('form-input-reorder_point')
        await reorder.fill('500')
        await reorder.press('Tab')
        const saved = productPatched(page)
        await itemPage(page).getByTestId('product-save').click()
        expect((await saved).status()).toBe(200)

        await expect(lowRowNamed(dashboard, name)).toHaveCount(1)
        await expect(lowRowNamed(dashboard, name)).toContainText('Reorder at 500')
        await expect.poll(() => countOf(dashboard)).toBe(before + 1)

        // Inactive: not counted and not listed.
        await itemPage(page).getByTestId('item-more').click()
        const inactive = productPatched(page)
        await menuOption(page, 'Make inactive').click()
        expect((await inactive).status()).toBe(200)
        await expect(lowRowNamed(dashboard, name)).toHaveCount(0)
        await expect.poll(() => countOf(dashboard)).toBe(before)
        await dashboard.close()
    })

    test('loading, error with Retry, a failed Inventory-item read, and the phone card', async ({
        page,
    }) => {
        // Loading: the Inventory-item read lands, the low-items read is held.
        const held = await openFakedDashboard(page, { low: 'hold', inventory: 'pass' })
        await held.inventoryRead
        await expect(
            lowWidget(held.fresh).getByTestId('dashboard-widget-lowStock-skeleton')
        ).toBeVisible()
        await expect(lowWidget(held.fresh)).toContainText(LOW_STOCK_TEXTS.title)
        await held.release()
        await held.fresh.close()

        // Error: each low-items read fails (the page reads it more than once while it opens)
        // until the fake is lifted; the other widgets draw; Retry draws the figure.
        const failing = await openFakedDashboard(page, { low: 'fail', inventory: 'pass' })
        const error = lowWidget(failing.fresh).getByTestId('dashboard-widget-lowStock-error')
        await expect(error).toContainText('This widget could not load.')
        await expect(widget(failing.fresh, 'sales')).toBeVisible()
        await expect(
            widget(failing.fresh, 'sales').getByTestId('dashboard-widget-sales-error')
        ).toHaveCount(0)
        failing.liftLow()
        await lowWidget(failing.fresh).getByTestId('dashboard-widget-lowStock-retry').click()
        await expect(lowCount(failing.fresh)).toBeVisible()
        await expect(error).toHaveCount(0)
        await failing.fresh.close()

        // A failed Inventory-item read shows the error card, not a missing widget.
        const noRead = await openFakedDashboard(page, { low: 'pass', inventory: 'fail' })
        await expect(
            lowWidget(noRead.fresh).getByTestId('dashboard-widget-lowStock-error')
        ).toContainText('This widget could not load.')
        await noRead.fresh.close()

        // Phone: the same card in the one column, after Sales.
        await cutRealtime(page)
        await fakeDefaultPrefs(page)
        await login(page)
        await navigateToPackage(page, 'books')
        await page.setViewportSize(PHONE)
        await openDashboard(page)
        await expect(lowWidget(page)).toBeVisible()
        await expect
            .poll(async () => {
                const order = await gridOrder(page)
                return order.indexOf('lowStock') - order.indexOf('sales')
            })
            .toBe(1)
        await expect
            .poll(async () => {
                const [sales, low] = await Promise.all([
                    widget(page, 'sales').boundingBox(),
                    lowWidget(page).boundingBox(),
                ])
                if (!sales || !low) return 'a card is not laid out'
                if (Math.abs(sales.x - low.x) > 1) return 'Low stock is not under Sales'
                if (low.y < sales.y + sales.height - 1)
                    return 'Low stock does not start below Sales'
                return 'one column'
            })
            .toBe('one column')

        const mailers = lowRow(page, MAILERS_ID)
        await expect(mailers).toBeVisible()
        await expect
            .poll(async () => (await mailers.boundingBox())?.height ?? 0)
            .toBeGreaterThanOrEqual(44)
        const onHand = mailers.getByText(`${BUBBLE_MAILERS.quantity_on_hand} on hand`, {
            exact: true,
        })
        await expect(onHand).toBeVisible()
        const [scrollWidth, clientWidth] = await onHand.evaluate(el => [
            el.scrollWidth,
            el.clientWidth,
        ])
        expect(scrollWidth, '"8 on hand" is not cut').toBe(clientWidth)
    })
})
