// The import of accounts when a call fails, when the user leaves, and its preview and keys
import { expect, holdWrites, type login, PHONE, test } from '@tinycld/core/e2e-helpers'
import {
    bookToMake,
    createBook,
    deleteBook,
    openBooks,
    openSettingsSection,
    shown,
} from './helpers/book'
import {
    accountRow,
    chooseFile,
    HEADER,
    openImport,
    openSeededChart,
    refuseAccountLoads,
    showChart,
    uniqueName,
    utilities,
} from './helpers/chart'

type Page = Parameters<typeof login>[0]

const CALL = { call: 'books.importAccounts' }
// Two calls of the server: 200 rows and 50
const TWO_CALLS = Array.from({ length: 250 }, (_, n) => utilities(`Account ${n}`))

/** The preview of `rows` in a new book, which the caller deletes. */
async function previewInNewBook(page: Page, rows: string[]) {
    await openBooks(page)
    await openSettingsSection(page, 'books')
    const book = bookToMake('Faults')
    await createBook(page, book)
    await showChart(page)
    await openImport(page)
    await chooseFile(page, [HEADER, ...rows].join('\n'))
    await page.getByTestId('account-import-next').click()
    return book
}

async function removeBook(page: Page, book: ReturnType<typeof bookToMake>) {
    await openSettingsSection(page, 'books')
    await deleteBook(page, book)
}

async function previewInSeededBook(page: Page, rows: string[]) {
    await openSeededChart(page)
    await openImport(page)
    await chooseFile(page, [HEADER, ...rows].join('\n'))
    await page.getByTestId('account-import-next').click()
}

test('a lost answer of the last call still gives the summary', async ({ page }) => {
    const writes = await holdWrites(page, CALL)
    await previewInSeededBook(page, [
        utilities(uniqueName('Lost')),
        utilities(uniqueName('Answer')),
        '6100,Rent,Expense,Rent or lease,,,',
    ])
    writes.start()
    await page.getByRole('button', { name: 'Import 2 accounts' }).click()
    await writes.loseAnswer()
    await expect(page.getByText('2 created', { exact: true })).toBeVisible()
    await expect(page.getByText('1 skipped', { exact: true })).toBeVisible()
})

test('a refused second call, and a repeat, count each row one time', async ({ page }) => {
    const writes = await holdWrites(page, CALL)
    const book = await previewInNewBook(page, TWO_CALLS)
    writes.start()
    await page.getByRole('button', { name: 'Import 250 accounts' }).click()
    await writes.accept()
    await writes.refuse({ code: 'rejected', reason: 'refused', message: 'Not now.' })
    await expect(page.getByRole('alert')).toContainText('The import stopped: Not now.')
    await expect(page.getByText('200 of 250 imported')).toBeVisible()
    writes.stop()
    await page.getByRole('button', { name: 'Import 50 accounts' }).click()
    await expect(page.getByText('250 created', { exact: true })).toBeVisible()
    await expect(page.getByText('0 skipped', { exact: true })).toBeVisible()
    await removeBook(page, book)
})

test('the import sends no more calls after the user leaves its screen', async ({ page }) => {
    const writes = await holdWrites(page, CALL)
    // Inactive accounts, which the chart hides: it says so when the rows of the first call are there
    const inactive = Array.from({ length: 250 }, (_, n) => `,Old ${n},Expense,Utilities,,,yes`)
    const book = await previewInNewBook(page, inactive)
    writes.start()
    await page.getByRole('button', { name: 'Import 250 accounts' }).click()
    await writes.arrived()
    await showChart(page)
    // A later call gets to the server
    writes.stop()
    await writes.accept()
    await expect(shown(page, 'account-empty-show-inactive')).toBeVisible()
    // The same file shows what the server has: the rows of the first call, and no more
    await openImport(page)
    await chooseFile(page, [HEADER, ...inactive].join('\n'))
    await page.getByTestId('account-import-next').click()
    await expect(page.getByText('50 to import, 200 skipped, 0 with errors.')).toBeVisible()
    await removeBook(page, book)
})

test('a preview has the status first, and type and parent from a tablet up', async ({ page }) => {
    await previewInSeededBook(page, [utilities(uniqueName('Column'))])
    const row = page.getByTestId('account-import-row-1')
    await expect(row).toHaveText(/^Ready/)
    await page.setViewportSize({ width: 900, height: 900 })
    await expect(row.getByTestId('account-import-type')).toHaveText('Expense')
    await expect(row.getByTestId('account-import-parent')).toBeVisible()
    await page.setViewportSize(PHONE)
    await expect(row.getByTestId('account-import-type')).toHaveCount(0)
})

test('the list of the preview is in no other scroller', async ({ page }) => {
    await previewInSeededBook(page, [utilities(uniqueName('Scroll'))])
    const outer = await page.getByRole('list', { name: '1 rows' }).evaluate(list => {
        let count = 0
        for (let at = list.parentElement; at; at = at.parentElement) {
            if (['auto', 'scroll'].includes(getComputedStyle(at).overflowY)) count += 1
        }
        return count
    })
    expect(outer).toBe(0)
})

test('the keys go through the import', async ({ page }) => {
    await openSeededChart(page)
    await openImport(page)
    const name = uniqueName('Keyed')
    const chooser = page.waitForEvent('filechooser')
    await page.keyboard.press('o')
    await (await chooser).setFiles({
        name: 'accounts.csv',
        mimeType: 'text/csv',
        buffer: Buffer.from([HEADER, utilities(name)].join('\n')),
    })
    await expect(page.getByTestId('account-import-next')).toBeVisible()
    await page.keyboard.press('b')
    await expect(page.getByRole('button', { name: 'Choose file' })).toBeVisible()
    await chooseFile(page, [HEADER, utilities(name)].join('\n'))
    await expect(page.getByTestId('account-import-next')).toBeVisible()
    await page.keyboard.press('ControlOrMeta+Enter')
    await expect(page.getByRole('button', { name: 'Import 1 account' })).toBeVisible()
    await page.keyboard.press('ControlOrMeta+Enter')
    await expect(page.getByText('1 created', { exact: true })).toBeVisible()
    await page.keyboard.press('ControlOrMeta+Enter')
    await expect(accountRow(page, name)).toBeVisible()
})

test('a second file replaces one that is still read', async ({ page }) => {
    // The read of `slow.csv` ends only when the test says so
    await page.addInitScript(() => {
        const read = Blob.prototype.text
        Blob.prototype.text = function text() {
            if (!(this instanceof File) || this.name !== 'slow.csv') return read.call(this)
            return new Promise(resolve => {
                Object.assign(window, { endSlowRead: () => resolve(read.call(this)) })
            })
        }
    })
    await openSeededChart(page)
    await openImport(page)
    await chooseFile(page, 'Slow,Type\nCash,Bank', 'slow.csv')
    await chooseFile(page, 'Fast,Type\nCash,Bank')
    await expect(page.getByTestId('account-import-map-type-pick')).toBeVisible()
    await page.evaluate(() => (window as unknown as { endSlowRead: () => void }).endSlowRead())
    await page.getByTestId('account-import-map-name-pick').click()
    await expect(page.getByRole('menuitem', { name: 'Fast', exact: true })).toBeVisible()
    await expect(page.getByRole('menuitem', { name: 'Slow', exact: true })).toHaveCount(0)
})

test('an import with no loaded accounts says so, and starts after another try', async ({
    page,
}) => {
    const loads = await refuseAccountLoads(page)
    await openSeededChart(page, { expectRows: false })
    await expect(page.getByTestId('accounts-error')).toBeVisible()
    // full load: a chart that did not load has no way to the import, so its address is opened
    await page.goto(`${page.url()}/import`)
    const failure = page.getByTestId('account-import-error')
    await expect(failure).toContainText('Could not load accounts')
    loads.allow()
    await failure.getByRole('button', { name: 'Retry' }).click()
    await expect(page.getByRole('button', { name: 'Choose file' })).toBeVisible()
})
