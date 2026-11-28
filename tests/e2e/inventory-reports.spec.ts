import { expect, type Page, test } from '@playwright/test'
import {
    BUBBLE_MAILERS,
    reportItemLabel,
    VALUATION_DETAIL_TITLE,
} from '~/tinycld/books/lib/inventory-reports-fixture'
import { DESKTOP, PHONE } from './account-register-helpers'
import {
    choosePeriod,
    csvRecords,
    exportReport,
    pressFigure,
    type ReportSnapshot,
    reportLinesUnder,
    reportOpeningUnder,
    reportSnapshot,
} from './books-report-helpers'
import { centsOf } from './customer-balance-helpers'
import { runLanded } from './expenses-by-vendor-helpers'
import {
    ADJUSTMENT_URL,
    adjustmentLineCell,
    makeInventoryItem,
    openItem,
    openNewAdjustment,
    pickAdjustmentItem,
    postAdjustment,
    reportSideScroll,
    shown,
} from './inventory-adjust-helpers'
import {
    openValuationDetail,
    openValuationSummary,
    pickItem,
    reportRow,
    rowBoxes,
    shownReport,
} from './inventory-reports-helpers'
import { openOtherBooksPage } from './journal-entries-helpers'
import { uniqueName } from './products-services-helpers'
import { openBooks } from './record-form-helpers'

// The Inventory Valuation Summary and Detail (inventory-reports spec §3.2, §3.3, §3.7).
// The seeded Bubble mailers (BUBBLE_MAILERS: 8 units worth $19.20, opened on 2026-08-03)
// are read, never written; the live step makes an item of its own.

const MAILERS = reportItemLabel(BUBBLE_MAILERS)
const TABLET = { width: 1024, height: 800 }
const NARROW = { width: 768, height: 1024 }
// Lesson 20: phone report tests run at 375 as well as 390; the two widths wrap differently.
const PHONE_375 = { width: 375, height: 812 }
const PHONES = [PHONE, PHONE_375]

type Row = ReportSnapshot['rows'][number]

function rowLabelled(snapshot: ReportSnapshot, label: string): Row | undefined {
    return snapshot.rows.find(row => row.label === label)
}

// The group row whose label ends with `name`: an item made by the test has a code the
// server derives from its name.
function itemRowOf(snapshot: ReportSnapshot, name: string): Row | undefined {
    return snapshot.rows.find(row => row.kind === 'group' && row.label.endsWith(name))
}

// The rows of the section labelled `label`, from its row to its subtotal.
function sectionOf(snapshot: ReportSnapshot, label: string): Row[] {
    const start = snapshot.rows.findIndex(row => row.kind === 'group' && row.label === label)
    if (start < 0) return []
    const after = snapshot.rows.slice(start + 1)
    const end = after.findIndex(row => row.kind === 'subtotal')
    return end < 0 ? after : after.slice(0, end + 1)
}

// The shown Summary has no item picked: picks only the mailers.
function pickMailers(page: Page) {
    return pickItem(page, {
        from: 'add-filter',
        search: BUBBLE_MAILERS.name,
        label: MAILERS,
        picked: 1,
    })
}

// Waits until the shown report has a row and reads its sideways scroll.
async function expectNoSideScroll(page: Page, size: { width: number; height: number }) {
    await page.setViewportSize(size)
    await expect.poll(() => reportSideScroll(page), `no sideways scroll at ${size.width}`).toBe(0)
}

test.describe('inventory-reports: valuation reports', () => {
    test("the Reports menu opens the Summary, an item's moves open their documents, and a post shows with no reload", async ({
        page,
    }) => {
        await openBooks(page, DESKTOP)
        const name = uniqueName('Valuation live item')
        await makeInventoryItem(page, { name, quantity: '5', value: '20.00' })

        await openValuationSummary(page)
        // The table mounts only the rows near the view: the Item pick keeps the rows read.
        await pickMailers(page)
        await expect
            .poll(async () => {
                const row = rowLabelled(await reportSnapshot(page), MAILERS)
                return (
                    row && {
                        quantity: row.cells.quantity,
                        value: centsOf(row.cells.value ?? ''),
                        avg: centsOf(row.cells.avg ?? ''),
                    }
                )
            })
            .toEqual({ quantity: '8', value: 1_920, avg: 240 })
        await expect
            .poll(
                async () =>
                    (await reportSnapshot(page)).rows.find(row => row.kind === 'total')?.cells.pct
            )
            .toBe('100.00%')

        // The mailers' row opens to its moves; the opening move opens its adjustment.
        await reportRow(page, MAILERS).click()
        await expect
            .poll(async () =>
                reportLinesUnder(await reportSnapshot(page), MAILERS).map(row => row.label)
            )
            .toContainEqual(expect.stringMatching(/ · Opening stock$/))
        const lines = reportLinesUnder(await reportSnapshot(page), MAILERS)
        const opening = lines.find(row => row.label.endsWith(' · Opening stock'))
        if (!opening) throw new Error('no Opening stock row under the mailers')
        await reportRow(page, opening.label).click()
        await expect(page).toHaveURL(ADJUSTMENT_URL)
        await expect(shown(page, 'inventory-adjustment-read')).toContainText(BUBBLE_MAILERS.name)

        // Live: the Summary on this page, with the test's own item picked too, follows a
        // post made on a second page; this page is never left and never reloaded.
        await page.goBack()
        await expect(page.getByTestId('report-table').filter({ visible: true })).toBeVisible()
        await pickItem(page, {
            from: 'chip',
            search: name,
            label: new RegExp(`${name}$`),
            picked: 2,
        })
        await expect
            .poll(async () => itemRowOf(await reportSnapshot(page), name)?.cells.quantity)
            .toBe('5')
        const other = await openOtherBooksPage(page, ['products'])
        await openNewAdjustment(other)
        await pickAdjustmentItem(other, 0, name)
        await adjustmentLineCell(other, 0, 'change').fill('2')
        await adjustmentLineCell(other, 0, 'value').fill('8.00')
        await postAdjustment(other)
        await other.close()
        await expect
            .poll(async () => itemRowOf(await reportSnapshot(page), name)?.cells.quantity)
            .toBe('7')
    })

    test("the item page's Valuation detail shows the mailers' moves, exports them, and the Summary drills into it", async ({
        page,
    }) => {
        await openBooks(page, DESKTOP)
        await openItem(page, BUBBLE_MAILERS.name)
        await openValuationDetail(page)
        await expect(
            page.getByTestId('report-param-items').filter({ visible: true })
        ).toContainText(MAILERS)

        const allDates = runLanded(page, params =>
            JSON.stringify(params.period ?? '').includes('allDates')
        )
        await choosePeriod(page, { preset: 'allDates' })
        await allDates
        await expect
            .poll(async () => {
                const section = sectionOf(await reportSnapshot(page), MAILERS)
                return section.map(row => ({
                    kind: row.kind,
                    label: row.kind === 'opening' ? row.label : undefined,
                    transaction: row.kind === 'detail' ? row.cells.transaction : undefined,
                }))
            })
            .toEqual([
                { kind: 'opening', label: 'Beginning balance', transaction: undefined },
                { kind: 'detail', label: undefined, transaction: 'Opening stock' },
                { kind: 'subtotal', label: undefined, transaction: undefined },
            ])
        const snapshot = await reportSnapshot(page)
        const section = sectionOf(snapshot, MAILERS)
        const move = section.find(row => row.kind === 'detail')
        const subtotal = section.find(row => row.kind === 'subtotal')
        expect(reportOpeningUnder(snapshot, MAILERS)?.label).toBe('Beginning balance')
        expect(move?.cells.quantity).toBe('8')
        expect(centsOf(move?.cells.unit_cost ?? '')).toBe(240)
        expect(move?.cells.on_hand).toBe('8')
        expect(centsOf(move?.cells.asset_value ?? '')).toBe(1_920)
        expect(subtotal?.cells.on_hand).toBe('8')
        expect(centsOf(subtotal?.cells.asset_value ?? '')).toBe(1_920)

        // The CSV holds the same Quantity and Asset value on the opening move's line.
        const { bytes } = await exportReport(page, 'csv')
        const [heading, ...records] = csvRecords(bytes)
        const at = (label: string) => {
            const index = heading.indexOf(label)
            expect(index, `the CSV has a ${label} column`).toBeGreaterThanOrEqual(0)
            return index
        }
        const csvMove = records.find(record => record[at('Transaction')] === 'Opening stock')
        expect(csvMove, 'the CSV has the opening move').toBeDefined()
        expect(csvMove?.[at('Quantity')]).toBe('8')
        expect(centsOf(csvMove?.[at('Asset value')] ?? '')).toBe(1_920)

        // The Summary's Asset value of the mailers opens this Detail for the item. The
        // Detail opened above stays in the DOM, hidden under the Summary: press the shown one.
        await openValuationSummary(page)
        await pickMailers(page)
        await pressFigure(page, 'value', MAILERS, shownReport(page))
        await expect(
            page.getByTestId('report-document-title').filter({ visible: true })
        ).toHaveText(VALUATION_DETAIL_TITLE)
        await expect(
            page.getByTestId('report-param-items').filter({ visible: true })
        ).toContainText(MAILERS)
        await expect
            .poll(async () =>
                sectionOf(await reportSnapshot(page), MAILERS).some(
                    row => row.kind === 'detail' && row.cells.transaction === 'Opening stock'
                )
            )
            .toBe(true)
    })

    // A phone run: the phone path is other code (each report's `mobile` arrangement, core's
    // phone row layout).
    test('on 390 and 375 phones the Summary and the Detail keep their arrangements and never scroll sideways', async ({
        page,
    }) => {
        await openBooks(page, DESKTOP)
        await openValuationSummary(page)
        await pickMailers(page)
        await page.setViewportSize(PHONE)
        const mailers = rowLabelled(await reportSnapshot(page), MAILERS)
        if (!mailers) throw new Error(`no mounted row ${MAILERS}`)
        for (const phone of PHONES) {
            await page.setViewportSize(phone)
            await expect
                .poll(async () => {
                    const box = await rowBoxes(page, mailers.id, [
                        'quantity',
                        'value',
                        'avg',
                        'pct',
                    ])
                    const { label, quantity, value, avg, pct } = box
                    if (!label || !quantity || !value || !avg || !pct) return null
                    return {
                        figuresBelowLabel: quantity.top >= label.bottom - 1,
                        quantityAndValueShareATop: Math.abs(quantity.top - value.top) <= 1,
                        avgBelowQuantity: avg.top >= quantity.bottom - 1,
                        avgAndPctShareATop: Math.abs(avg.top - pct.top) <= 1,
                    }
                }, `the Summary's phone arrangement at ${phone.width}`)
                .toEqual({
                    figuresBelowLabel: true,
                    quantityAndValueShareATop: true,
                    avgBelowQuantity: true,
                    avgAndPctShareATop: true,
                })
            await expectNoSideScroll(page, phone)
        }
        await expectNoSideScroll(page, NARROW)
        await expectNoSideScroll(page, TABLET)

        await page.setViewportSize(PHONE)
        await pressFigure(page, 'value', MAILERS, shownReport(page))
        await expect(
            page.getByTestId('report-document-title').filter({ visible: true })
        ).toHaveText(VALUATION_DETAIL_TITLE)
        await expect
            .poll(
                async () =>
                    sectionOf(await reportSnapshot(page), MAILERS).find(
                        row => row.kind === 'detail'
                    )?.id
            )
            .toBeTruthy()
        const move = sectionOf(await reportSnapshot(page), MAILERS).find(
            row => row.kind === 'detail'
        )
        if (!move) throw new Error(`no move row under ${MAILERS}`)
        for (const phone of PHONES) {
            await page.setViewportSize(phone)
            await expect
                .poll(async () => {
                    const { label, transaction } = await rowBoxes(page, move.id, ['transaction'])
                    if (!label || !transaction) return null
                    return Math.abs(transaction.top - label.top) <= 1
                }, `the move's Transaction is on the label's line at ${phone.width}`)
                .toBe(true)
            await expectNoSideScroll(page, phone)
        }
        await expectNoSideScroll(page, NARROW)
        await expectNoSideScroll(page, TABLET)
    })
})
