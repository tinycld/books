import { expect, type Locator, type Page } from '@playwright/test'
import { rowOf } from '@tinycld/core/e2e-helpers'
import {
    STOCK_STATUS_TITLE,
    VALUATION_DETAIL_TITLE,
    VALUATION_SUMMARY_TITLE,
} from '~/tinycld/books/lib/inventory-reports-fixture'
import { type ReportSnapshot, reportSnapshot } from './books-report-helpers'
import { runLanded } from './expenses-by-vendor-helpers'
import { itemPage, itemTab, shown } from './inventory-adjust-helpers'
import { openProductsList } from './products-services-helpers'
import { shownTestId } from './shown-test-id'

// The inventory reports (inventory-reports spec §3.2, §3.3, §3.4, §3.7): the Summary and
// Stock Status from the Products and services list's Reports menu, the Detail from an item
// page's Stock tab. Each runs in core's report view, so the reads go through core's test ids.

function shownReportTitle(page: Page): Locator {
    return shownTestId(page, 'report-document-title').filter({ visible: true })
}

/**
 * The report screen on view. A stacked screen keeps its hidden report in the DOM (the
 * Detail under a Summary opened after it), so each read or press of the shown report is
 * scoped to this, never to the first report table of the page.
 */
export function shownReport(page: Page): Locator {
    return shownTestId(page, 'report-screen').filter({ visible: true })
}

// Waits for the shown report's table and its title.
async function expectReport(page: Page, title: string) {
    await expect(shownReport(page)).toBeVisible()
    await expect(shownTestId(page, 'report-table').filter({ visible: true })).toBeVisible()
    await expect(shownReportTitle(page)).toHaveText(title)
}

/**
 * From anywhere in Books: the Products and services list, its Reports menu, then
 * Inventory Valuation Summary. Waits for the report's first run, its table and its title.
 */
export async function openValuationSummary(page: Page) {
    await openProductsList(page)
    const menu = shown(page, 'products-reports-menu')
    await expect(menu).toHaveText('Reports')
    await menu.click()
    const item = shown(page, 'products-report-valuation')
    await expect(item).toHaveText(VALUATION_SUMMARY_TITLE)
    const landed = runLanded(page, () => true)
    await item.click()
    await landed
    await expectReport(page, VALUATION_SUMMARY_TITLE)
}

/**
 * From anywhere in Books: the Products and services list, its Reports menu, then Stock
 * Status (inventory-reports spec §2, §3.4). Waits for the report's first run, its table and
 * its title.
 */
export async function openStockStatus(page: Page) {
    await openProductsList(page)
    const menu = shown(page, 'products-reports-menu')
    await expect(menu).toHaveText('Reports')
    await menu.click()
    const item = shown(page, 'products-report-stock-status')
    await expect(item).toHaveText(STOCK_STATUS_TITLE)
    const landed = runLanded(page, () => true)
    await item.click()
    await landed
    await expectReport(page, STOCK_STATUS_TITLE)
}

// The mounted item rows of the shown Stock Status, in screen order: a flat list, so every
// row is an item in one bin (its label, and its cells by column id).
export async function stockStatusRows(page: Page): Promise<ReportSnapshot['rows']> {
    return (await reportSnapshot(page)).rows.filter(row => row.kind === 'detail')
}

/**
 * An item page must be shown. Its Stock tab, then the tab's "Valuation detail" link. Waits
 * for the report's first run, its table and its title.
 */
export async function openValuationDetail(page: Page) {
    await expect(itemPage(page)).toBeVisible()
    const tab = itemTab(page, 'Stock')
    await tab.click()
    await expect(tab).toHaveAttribute('aria-selected', 'true')
    const link = shown(page, 'item-valuation-detail')
    await expect(link).toHaveText('Valuation detail')
    const landed = runLanded(page, () => true)
    await link.click()
    await landed
    await expectReport(page, VALUATION_DETAIL_TITLE)
}

// The PocketBase ids (15 lowercase letters and digits) a posted param holds.
function idsIn(value: unknown): number {
    return (JSON.stringify(value ?? '').match(/\b[a-z0-9]{15}\b/g) ?? []).length
}

/**
 * The shown report has an Item param. Opens its picker (Add filter while no item is
 * picked, else the chip), searches `search`, ticks the option whose label is `label` (a
 * made item's code is the server's, so a pattern may match its label), and applies.
 * Waits for the run whose Item param holds `picked` items: core keeps the previous run's
 * rows on screen until it lands.
 */
export async function pickItem(
    page: Page,
    pick: { from: 'chip' | 'add-filter'; search: string; label: string | RegExp; picked: number }
) {
    const report = shownReport(page)
    if (pick.from === 'chip') await report.getByTestId('report-param-items').click()
    else {
        await report.getByTestId('report-add-filter').click()
        await shownTestId(page, 'report-add-filter-items').click()
    }
    const picker = shownTestId(page, 'report-filter-picker')
    await expect(picker).toBeVisible()
    await picker.getByTestId('report-filter-search').fill(pick.search)
    const option = picker.getByRole('checkbox', { name: pick.label, exact: true })
    await expect(option).toBeVisible()
    await option.click()
    const landed = runLanded(page, params => idsIn(params.items) === pick.picked)
    await picker.getByTestId('report-filter-apply').click()
    await expect(picker).toBeHidden()
    await landed
}

// The label cell of the shown report's row whose whole label is `label`.
export function reportRow(page: Page, label: string): Locator {
    return rowOf(page, label, shownReport(page))
}

export type Box = { top: number; bottom: number; left: number; right: number }

/**
 * The boxes of a row of the shown report table, read in one pass: its label cell
 * (`report-row-<id>`) and each cell of `columns` (`report-cell-<col>-<id>`); null for a
 * part that is not mounted.
 */
export function rowBoxes(
    page: Page,
    rowId: string,
    columns: readonly string[]
): Promise<Record<string, Box | null>> {
    return page.evaluate(
        ({ id, cols }) => {
            const table = [...document.querySelectorAll('[data-testid="report-table"]')].find(
                node => node.checkVisibility()
            )
            const boxOf = (testId: string) => {
                const node = [...(table?.querySelectorAll('[data-testid]') ?? [])].find(
                    element => element.getAttribute('data-testid') === testId
                )
                if (!node) return null
                const { top, bottom, left, right } = node.getBoundingClientRect()
                return { top, bottom, left, right }
            }
            const out: Record<
                string,
                { top: number; bottom: number; left: number; right: number } | null
            > = {
                label: boxOf(`report-row-${id}`),
            }
            for (const col of cols) out[col] = boxOf(`report-cell-${col}-${id}`)
            return out
        },
        { id: rowId, cols: [...columns] }
    )
}
