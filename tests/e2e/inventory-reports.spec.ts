import { expect, type Page, test } from '@playwright/test'
import { chooseParamOption } from '@tinycld/core/e2e-helpers'
import {
    INVENTORY_ITEM_IDS,
    INVENTORY_PRINTER,
    inventoryItem,
} from '~/tinycld/books/lib/inventory-adjust-fixture'
import {
    BUBBLE_MAILERS,
    LOW_STOCK_WORDS,
    REPORT_BIN_IDS,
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
    reportSnapshotAtEnd,
    reportSnapshotAtTop,
    snapshotWhen,
} from './books-report-helpers'
import { centsOf } from './customer-balance-helpers'
import { runLanded } from './expenses-by-vendor-helpers'
import {
    ADJUSTMENT_URL,
    adjustmentLineCell,
    binRow,
    chooseStockParam,
    itemPage,
    makeInventoryItem,
    openBins,
    openCountSheetFromBins,
    openCountSheetOfBin,
    openItem,
    openNewAdjustment,
    PRODUCT_URL,
    pickAdjustmentItem,
    pickOnlyBin,
    postAdjustment,
    reportSideScroll,
    shown,
} from './inventory-adjust-helpers'
import {
    openStockStatus,
    openValuationDetail,
    openValuationSummary,
    pickItem,
    reportRow,
    rowBoxes,
    shownReport,
    stockStatusRows,
} from './inventory-reports-helpers'
import { openOtherBooksPage } from './journal-entries-helpers'
import { uniqueName } from './products-services-helpers'
import { openBooks } from './record-form-helpers'
import { shownTestId } from './shown-test-id'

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
        await expect(shownTestId(page, 'report-table').filter({ visible: true })).toBeVisible()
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
            shownTestId(page, 'report-param-items').filter({ visible: true })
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
            shownTestId(page, 'report-document-title').filter({ visible: true })
        ).toHaveText(VALUATION_DETAIL_TITLE)
        await expect(
            shownTestId(page, 'report-param-items').filter({ visible: true })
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
            shownTestId(page, 'report-document-title').filter({ visible: true })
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

// Stock Status and its Count sheet (inventory-reports spec §3.4). The seed's mailers are in
// two bins (8 opened in A-10, SEED_MAILERS_TRANSFER moves 3 to A-2) and low; the printer has
// no stock and the default bin A-2 (SEED_PRINTER_DEFAULT_BIN), so its one row is at 0. Other
// specs leave items and low items of their own: a test reads named rows, never a count.

const PRINTER = reportItemLabel(INVENTORY_PRINTER)
const PAPER_ROLL = reportItemLabel(inventoryItem(INVENTORY_ITEM_IDS.paperRoll))
const LABELS = reportItemLabel(inventoryItem(INVENTORY_ITEM_IDS.labels))
const A2 = 'A-2'
const A10 = 'A-10'
const NO_BIN = 'No bin'

function rowsOf(rows: Row[], label: string): Row[] {
    return rows.filter(row => row.label === label)
}

// What a Stock status row shows of a bin.
function binLine(row: Row) {
    return {
        bin: row.cells.bin,
        in_bin: row.cells.in_bin,
        on_hand: row.cells.on_hand,
        status: row.cells.status,
    }
}

// The index of the first row whose Bin cell is `bin`; -1 when none is mounted.
function firstIn(rows: Row[], bin: string): number {
    return rows.findIndex(row => row.cells.bin === bin)
}

// The text in the warning tone (core's `text-warning`) inside the shown cell `column` of a row.
function toneOf(page: Page, column: string, rowId: string) {
    return shown(page, `report-cell-${column}-${rowId}`).locator('.text-warning')
}

// A run with core's heading sort on `col` in direction `dir` (options.sort, not a param).
function sortLanded(page: Page, col: string, dir: 'asc' | 'desc') {
    return page.waitForResponse(response => {
        if (!response.url().includes('/api/reports/run') || !response.ok()) return false
        const body = response.request().postDataJSON() as {
            options?: { sort?: { col: string; dir?: string }[] }
        } | null
        return (body?.options?.sort ?? []).some(sort => sort.col === col && sort.dir === dir)
    })
}

/**
 * The heading row of the shown report: the largest gap between two of its lines of
 * headings, and the least height of a heading. An empty line (a line whose columns are all
 * out of the result) is a gap of at least one heading's height.
 */
function headingGaps(page: Page): Promise<{ gap: number; least: number } | null> {
    return page.evaluate(() => {
        const row = [...document.querySelectorAll('[data-testid="report-heading-row"]')].find(
            node => node.checkVisibility()
        )
        if (!row) return null
        const boxes = [...row.querySelectorAll('[data-testid^="report-heading-"]')]
            .filter(node => node.checkVisibility())
            .map(node => node.getBoundingClientRect())
            .filter(box => box.height > 0)
        if (boxes.length === 0) return null
        const tops = [...new Set(boxes.map(box => Math.round(box.top)))].sort((a, b) => a - b)
        const bottomOf = (top: number) =>
            Math.max(...boxes.filter(box => Math.round(box.top) === top).map(box => box.bottom))
        let gap = 0
        for (let at = 1; at < tops.length; at++) {
            gap = Math.max(gap, tops[at] - bottomOf(tops[at - 1]))
        }
        const rowBox = row.getBoundingClientRect()
        gap = Math.max(gap, rowBox.bottom - bottomOf(tops[tops.length - 1]))
        return { gap, least: Math.min(...boxes.map(box => box.height)) }
    })
}

test.describe('inventory-reports: stock status', () => {
    test('the Reports menu opens Stock Status: the low mailers in two bins, the printer at 0, Low stock only, and a row opens its item', async ({
        page,
    }) => {
        await openBooks(page, DESKTOP)
        await openStockStatus(page)

        // The mailers: a row for each bin, in natural order, with the item's On hand and
        // the low words; the Status and On hand of a low row are in the warning tone.
        const all = await snapshotWhen(
            page,
            stockStatusRows,
            rows => rowsOf(rows, MAILERS).length === 2,
            `the two rows of ${MAILERS}`
        )
        expect(rowsOf(all, MAILERS).map(binLine)).toEqual([
            { bin: A2, in_bin: '3', on_hand: '8', status: LOW_STOCK_WORDS },
            { bin: A10, in_bin: '5', on_hand: '8', status: LOW_STOCK_WORDS },
        ])
        const [mailersRow] = rowsOf(all, MAILERS)
        await expect(toneOf(page, 'status', mailersRow.id)).toHaveCount(1)
        await expect(toneOf(page, 'on_hand', mailersRow.id)).toHaveCount(1)
        const notLow = all.find(row => row.cells.status === '' && row.cells.on_hand !== '')
        if (!notLow) throw new Error('no mounted row of an item that is not low')
        await expect(toneOf(page, 'on_hand', notLow.id)).toHaveCount(0)
        await expect(toneOf(page, 'status', notLow.id)).toHaveCount(0)

        // The printer has no stock: under All items it has exactly one row, at 0 in its
        // default bin A-2. The CSV holds every row, mounted or not.
        const { bytes } = await exportReport(page, 'csv')
        const [csvHeading, ...csvLines] = csvRecords(bytes)
        const at = (label: string) => {
            const index = csvHeading.indexOf(label)
            expect(index, `the CSV has a ${label} column`).toBeGreaterThanOrEqual(0)
            return index
        }
        expect(
            csvLines
                .filter(line => line[at('Item')] === PRINTER)
                .map(line => [line[at('Bin')], line[at('In bin')], line[at('On hand')]]),
            `the one row of ${PRINTER} under All items`
        ).toEqual([[A2, '0', '0']])

        // Low stock only: the mailers and the paper roll stay, the labels (not low) go, and
        // each row then shown says Low stock.
        await chooseStockParam(page, 'show', 'low', 'Low stock only')
        const low = await snapshotWhen(
            page,
            stockStatusRows,
            rows => rowsOf(rows, MAILERS).length === 2 && rowsOf(rows, PAPER_ROLL).length > 0,
            `the rows of ${MAILERS} and ${PAPER_ROLL} under Low stock only`
        )
        expect(rowsOf(low, LABELS), `${LABELS} is not low`).toEqual([])
        expect(
            low.filter(row => row.cells.status !== LOW_STOCK_WORDS).map(row => row.label),
            'every row under Low stock only says Low stock'
        ).toEqual([])

        // The printer has no stock: one row at 0 in its default bin A-2.
        await chooseStockParam(page, 'show', 'all', 'All items')
        await pickOnlyBin(page, A2, REPORT_BIN_IDS.a2)
        const inA2 = await snapshotWhen(
            page,
            stockStatusRows,
            rows => rowsOf(rows, PRINTER).length > 0 && rows.every(row => row.cells.bin === A2),
            `the rows of ${A2} with ${PRINTER}`
        )
        expect(
            rowsOf(inA2, PRINTER).map(row => [row.cells.bin, row.cells.in_bin, row.cells.on_hand])
        ).toEqual([[A2, '0', '0']])

        // A row opens the item page.
        const [printerRow] = rowsOf(inA2, PRINTER)
        await shownTestId(page, `report-row-${printerRow.id}`).filter({ visible: true }).click()
        await expect(page).toHaveURL(PRODUCT_URL)
        await expect(itemPage(page)).toContainText(INVENTORY_PRINTER.name)
    })

    test('Order = Bin walks the bins in natural order with No bin last; a sort from the Bin heading is in natural order both ways', async ({
        page,
    }) => {
        await openBooks(page, DESKTOP)
        await openStockStatus(page)
        await chooseStockParam(page, 'order', 'bin', 'Bin')

        const top = await snapshotWhen(
            page,
            async p => (await reportSnapshotAtTop(p)).rows.filter(row => row.kind === 'detail'),
            rows => firstIn(rows, A2) >= 0 && firstIn(rows, A10) >= 0,
            `the rows of ${A2} and ${A10} at the top`
        )
        expect(firstIn(top, A2), `${A2} is above ${A10}`).toBeLessThan(firstIn(top, A10))

        const end = await snapshotWhen(
            page,
            async p => (await reportSnapshotAtEnd(p)).rows.filter(row => row.kind === 'detail'),
            rows => firstIn(rows, NO_BIN) >= 0,
            `the ${NO_BIN} rows at the end`
        )
        const lastNamed = end.findLastIndex(row => row.cells.bin !== NO_BIN)
        expect(lastNamed, 'every No bin row is last').toBeLessThan(firstIn(end, NO_BIN))
        expect(end.at(-1)?.cells.bin).toBe(NO_BIN)

        // Only the seeded bins A-2 and A-10: rows that other specs add can make the rows
        // wrap, and a wrapped table has no heading buttons (core ReportTable, D10).
        const twoBins = runLanded(page, params => {
            const posted = JSON.stringify(params)
            return (
                params.order === 'bin' &&
                posted.includes(REPORT_BIN_IDS.a2) &&
                posted.includes(REPORT_BIN_IDS.a10)
            )
        })
        // The options load a page at a time: the search keeps both bins on the first page.
        await chooseParamOption(page, 'bins', {
            from: 'add-filter',
            search: 'A-',
            labels: [A2, A10],
        })
        await twoBins

        // The Bin heading sorts in natural order (spec §3.4, eval-gate revise 1): A-2 is
        // above A-10 ascending, and A-10 above A-2 descending. "No bin" last in both
        // directions is pinned in Go (TestStockStatusViewerSortOnBin): with the two bins
        // picked the table has no No bin row.
        const heading = shown(page, 'report-sort-bin')
        await expect(heading).toBeVisible()
        const ascending = sortLanded(page, 'bin', 'asc')
        await heading.click()
        await ascending
        await expect.poll(() => new URL(page.url()).searchParams.get('s')).toBe('bin:asc')
        const up = await snapshotWhen(
            page,
            async p => (await reportSnapshotAtTop(p)).rows.filter(row => row.kind === 'detail'),
            rows => firstIn(rows, A2) >= 0 && firstIn(rows, A10) >= 0,
            `the rows of ${A2} and ${A10} at the top, by the ascending heading sort`
        )
        expect(firstIn(up, A2), `ascending: ${A2} is above ${A10}`).toBeLessThan(firstIn(up, A10))

        const descending = sortLanded(page, 'bin', 'desc')
        await heading.click()
        await descending
        await expect.poll(() => new URL(page.url()).searchParams.get('s')).toBe('bin:desc')
        const down = await snapshotWhen(
            page,
            async p => (await reportSnapshotAtTop(p)).rows.filter(row => row.kind === 'detail'),
            rows => firstIn(rows, A2) >= 0 && firstIn(rows, A10) >= 0,
            `the rows of ${A10} and ${A2} at the top, by the descending heading sort`
        )
        expect(firstIn(down, A10), `descending: ${A10} is above ${A2}`).toBeLessThan(
            firstIn(down, A2)
        )
    })

    test('the Bin locations tab lists A-2 above A-10 and opens the Count sheet, whose PDF and CSV have its four columns; a row opens it for that bin', async ({
        page,
    }) => {
        await openBooks(page, DESKTOP)
        await openBins(page)
        await expect
            .poll(async () => {
                const a2 = await binRow(page, A2).boundingBox()
                const a10 = await binRow(page, A10).boundingBox()
                if (!a2 || !a10) return null
                return a2.y < a10.y
            }, `${A2} is above ${A10} in the bin list`)
            .toBe(true)

        await openCountSheetFromBins(page)
        await expect(shown(page, 'report-param-view')).toContainText('Count sheet')
        await expect(shown(page, 'report-param-order')).toContainText('Bin')
        const sheet = await snapshotWhen(
            page,
            reportSnapshot,
            s => s.rows.some(row => row.kind === 'detail'),
            'the rows of the Count sheet'
        )
        expect(sheet.headings).toEqual({
            name: 'Item',
            bin: 'Bin',
            in_bin: 'In bin',
            counted: 'Counted',
        })

        const pdf = await exportReport(page, 'pdf')
        expect(pdf.bytes.subarray(0, 4).toString('latin1')).toBe('%PDF')
        const csv = await exportReport(page, 'csv')
        const [heading] = csvRecords(csv.bytes)
        expect(heading).toEqual(['Item', 'Bin', 'In bin', 'Counted'])

        await openBins(page)
        await openCountSheetOfBin(page, A2)
        await expect(shown(page, 'report-param-bins')).toContainText(A2)
        await expect(shown(page, 'report-param-view')).toContainText('Count sheet')
        const ofBin = await snapshotWhen(
            page,
            stockStatusRows,
            rows => rowsOf(rows, MAILERS).length === 1,
            `the ${MAILERS} row of ${A2}`
        )
        expect(
            ofBin.filter(row => row.cells.bin !== A2).map(row => row.label),
            `only the rows of ${A2}`
        ).toEqual([])
        expect(rowsOf(ofBin, MAILERS)[0]?.cells.in_bin).toBe('3')
    })

    // A phone run: the phone path is other code (the report's `mobile` arrangement, core's
    // phone row layout and its heading lines).
    test('on 390 and 375 phones Stock Status keeps the label, Bin and Status lines, the Count sheet has a Counted line, and neither scrolls sideways', async ({
        page,
    }) => {
        await openBooks(page, DESKTOP)
        await openStockStatus(page)
        const all = await snapshotWhen(
            page,
            stockStatusRows,
            rows => rowsOf(rows, MAILERS).length === 2,
            `the two rows of ${MAILERS}`
        )
        const [mailers] = rowsOf(all, MAILERS)
        for (const phone of PHONES) {
            await page.setViewportSize(phone)
            await expect
                .poll(async () => {
                    const { label, bin, status } = await rowBoxes(page, mailers.id, [
                        'bin',
                        'status',
                    ])
                    if (!label || !bin || !status) return null
                    return {
                        binBelowLabel: bin.top >= label.bottom - 1,
                        binAndStatusShareATop: Math.abs(bin.top - status.top) <= 1,
                    }
                }, `the Stock status phone lines at ${phone.width}`)
                .toEqual({ binBelowLabel: true, binAndStatusShareATop: true })
        }
        for (const size of [...PHONES, NARROW, TABLET]) await expectNoSideScroll(page, size)

        await page.setViewportSize(PHONE)
        await chooseStockParam(page, 'view', 'count', 'Count sheet')
        const sheet = await snapshotWhen(
            page,
            stockStatusRows,
            rows => rowsOf(rows, MAILERS).length === 2,
            `the two Count sheet rows of ${MAILERS}`
        )
        const [counted] = rowsOf(sheet, MAILERS)
        for (const phone of PHONES) {
            await page.setViewportSize(phone)
            await expect
                .poll(async () => {
                    const boxes = await rowBoxes(page, counted.id, ['in_bin', 'counted', 'on_hand'])
                    if (!boxes.in_bin || !boxes.counted) return null
                    return {
                        countedBelowInBin: boxes.counted.top >= boxes.in_bin.bottom - 1,
                        onHand: boxes.on_hand,
                    }
                }, `the Count sheet row has a Counted line below In bin at ${phone.width}`)
                .toEqual({ countedBelowInBin: true, onHand: null })
            await expect
                .poll(async () => {
                    const gaps = await headingGaps(page)
                    return gaps && gaps.gap < gaps.least
                }, `the Count sheet heading has no empty line at ${phone.width}`)
                .toBe(true)
        }
        for (const size of [...PHONES, NARROW, TABLET]) await expectNoSideScroll(page, size)
    })
})
