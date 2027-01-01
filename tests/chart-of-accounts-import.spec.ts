// The import of accounts from a CSV file. A test that adds many accounts makes a book of its own
import { expect, type login, test } from '@tinycld/core/e2e-helpers'
import {
    bookToMake,
    createBook,
    deleteBook,
    openBooks,
    openSettingsSection,
    shown,
} from './helpers/book'
import { accountRow, openSeededChart, showChart, uniqueName } from './helpers/chart'

type Page = Parameters<typeof login>[0]

const HEADER = 'Number,Name,Type,Detail type,Parent,Description,Inactive'
const utilities = (name: string, parent = '') => `,${name},Expense,Utilities,${parent},,`

async function chooseFile(page: Page, text: string) {
    const chooser = page.waitForEvent('filechooser')
    await page.getByRole('button', { name: 'Choose file' }).click()
    await (await chooser).setFiles({
        name: 'accounts.csv',
        mimeType: 'text/csv',
        buffer: Buffer.from(text),
    })
}

async function openImport(page: Page) {
    await page
        .getByTestId('account-import-link')
        .or(page.getByTestId('account-empty-import'))
        .click()
    await expect(page.getByRole('button', { name: 'Choose file' })).toBeVisible()
}

test('a file with a wrong shape or no name column is refused', async ({ page }) => {
    await openSeededChart(page)
    await openImport(page)
    await chooseFile(page, 'Name;Type\nCash;Bank')
    await expect(page.getByRole('alert')).toContainText('Only comma-separated (CSV) files')

    await chooseFile(page, 'Title,Type\nCash,Bank')
    await page.getByTestId('account-import-next').click()
    await expect(page.getByTestId('account-import-map-errors')).toContainText(
        'Choose the column for Name'
    )
    await page.getByTestId('account-import-map-name-pick').click()
    await page.getByRole('menuitem', { name: 'Title', exact: true }).click()
    await page.getByTestId('account-import-next').click()
    await expect(page.getByTestId('account-import-row-1')).toContainText(
        'Error: detail type required'
    )
    await expect(page.getByTestId('account-import-run')).toBeDisabled()
})

test('the ready rows are added below their parents, and a present one is skipped', async ({
    page,
}) => {
    await openSeededChart(page)
    await openImport(page)
    const parent = uniqueName('Import')
    const child = uniqueName('Below')
    const rows = [utilities(child, parent), utilities(parent), '6100,Rent,Expense,Rent or lease,,,']
    await chooseFile(page, [HEADER, ...rows].join('\n'))
    await page.getByTestId('account-import-next').click()
    await expect(page.getByText('2 to import, 1 skipped, 0 with errors.')).toBeVisible()
    await expect(page.getByTestId('account-import-row-3')).toContainText('Skipped: already exists')
    await page.getByRole('button', { name: 'Import 2 accounts' }).click()
    await expect(page.getByText('2 created', { exact: true })).toBeVisible()
    await expect(page.getByText('1 skipped', { exact: true })).toBeVisible()
    await page.getByTestId('account-import-done').click()
    await expect(accountRow(page, child)).toBeVisible()
    await page.getByRole('button', { name: `Collapse ${parent}` }).click()
    await expect(accountRow(page, child)).toHaveCount(0)
})

test('a large file shows a window of its rows, and goes in more than one write', async ({
    page,
}) => {
    await openBooks(page)
    await openSettingsSection(page, 'books')
    const book = bookToMake('Large')
    await createBook(page, book)
    await showChart(page)
    await openImport(page)

    const many = Array.from({ length: 2000 }, (_, n) => utilities(`Account ${n}`))
    await chooseFile(page, [HEADER, ...many].join('\n'))
    await page.getByTestId('account-import-next').click()
    await expect(page.getByRole('button', { name: 'Import 2000 accounts' })).toBeVisible()
    await expect(page.getByTestId('account-import-row-1')).toBeVisible()
    await expect(page.getByTestId('account-import-row-2000')).toHaveCount(0)
    await page.getByRole('button', { name: 'Back' }).click()
    await page.getByRole('button', { name: 'Back' }).click()

    // 250 rows are two calls of the server
    await chooseFile(page, [HEADER, ...many.slice(0, 250)].join('\n'))
    await page.getByTestId('account-import-next').click()
    await page.getByRole('button', { name: 'Import 250 accounts' }).click()
    await expect(page.getByText('250 created', { exact: true })).toBeVisible()

    await openSettingsSection(page, 'books')
    await deleteBook(page, book)
})

test('a row that the server refuses stops the import and saves no row of its call', async ({
    page,
}) => {
    await openSeededChart(page)
    await openImport(page)
    const first = uniqueName('Retained')
    const second = uniqueName('Again')
    const retained = (name: string) => `,${name},Equity,Retained earnings,,,`
    await chooseFile(page, [HEADER, retained(first), retained(second)].join('\n'))
    await page.getByTestId('account-import-next').click()
    await page.getByRole('button', { name: 'Import 2 accounts' }).click()
    await expect(page.getByRole('alert')).toContainText(`The import stopped at Row 2, ${second}:`)
    await expect(page.getByRole('alert')).toContainText(
        'This chart already has a Retained earnings account.'
    )
    await showChart(page)
    await expect(shown(page, 'account-search')).toBeVisible()
    await expect(accountRow(page, first)).toHaveCount(0)
})
