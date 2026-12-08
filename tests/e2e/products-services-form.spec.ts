import { expect, type Page, test } from '@playwright/test'
import { login, navigateToPackage } from '@tinycld/core/e2e-helpers'
import { bookUrl } from './book-path'
import {
    afterNextFrames,
    createProduct,
    DESKTOP,
    discardDialog,
    expectSavedToList,
    field,
    isRecordsUrl,
    openChooser,
    openNewProduct,
    openProduct,
    pickOption,
    productEntry,
    productSurface,
    purchasesSwitch,
    searchProducts,
    selectItems,
    stampDigits,
    uniqueName,
    viewportName,
} from './products-services-helpers'

// The product form: create, change of type, and the refusals of a save. Each test
// creates its products through the form with `uniqueName`; no seeded product is edited.
// Every test runs on desktop only: the form's create, type and refusal logic is the same
// code on a phone (the phone layout is checkpoint 10's test 4).
//
// Not covered here: read-only users (the disabled chooser, the reader's titles and the
// Close-only footer) cannot be driven, because no read-only Books member is seeded;
// `chosenProductType`, `productTitle` and `recordFooter` are unit-tested. The e2e book has
// no Product sales account, so the Non-inventory income default is
// tests/product-defaults.test.ts. Its one Cost of goods sold account (5000, which the
// server made for the seeded Inventory item) is the expense default of a new product.
//
// The accounts-error test refuses the books_accounts read with `route.fulfill` and
// reloads on the open new form, so the new route's accounts query is not served from
// rows another screen loaded; the reload keeps the route, and nothing is written. The
// access-error test refuses the books_access read the same way: the sidebar, the New menu
// and the list read only `canWrite` from it, which stays false, so they still render.

const CONSULTING_INCOME = '4000 Consulting Income'
const SOFTWARE = '6200 Software Subscriptions'
const PURCHASE_FIELDS = ['purchase_description', 'cost', 'expense_account'] as const

async function openBooksAtDesktop(page: Page) {
    await login(page)
    await navigateToPackage(page, 'books')
    await page.setViewportSize(DESKTOP)
}

function purchaseCells(page: Page) {
    return PURCHASE_FIELDS.map(key => page.getByTestId(`form-field-${key}`))
}

// The Taxable switch: `form-input-taxable` is the toggle's wrapper, and core's Switch
// inside it (role switch, named by the label) takes the press.
function taxableSwitch(page: Page) {
    return page.getByTestId('form-input-taxable').getByRole('switch', { name: 'Taxable' })
}

const NEW_URL = bookUrl('products/new(\\?|$)')
const ACCOUNTS = '**/api/collections/books_accounts/records*'
const ACCESS = '**/api/collections/books_access/records*'

test.describe('products-services: product form', () => {
    test('creates a service through the chooser and Save and new keeps the type (desktop)', async ({
        page,
    }) => {
        await openBooksAtDesktop(page)
        const title = page.getByTestId('product-title')

        // The chooser's footer has Cancel only.
        await openChooser(page)
        await expect(page.getByTestId('product-cancel')).toBeVisible()
        await expect(page.getByTestId('product-save')).toHaveCount(0)

        // A row replaces the chooser with the form in place: Back returns to the list.
        await page.getByTestId('product-type-service').click()
        await expect(title).toHaveText('New service')
        expect(new URL(page.url()).pathname).toMatch(bookUrl('products/new$'))
        expect(new URL(page.url()).searchParams.get('type')).toBe('service')
        await page.goBack()
        await expect(page.getByTestId('products-list')).toBeVisible()
        await expect(page).toHaveURL(bookUrl('products$'))
        await expect(page.getByTestId('product-type-chooser')).toBeHidden()

        await openNewProduct(page, 'service')
        await expect(page.getByTestId('form-input-type')).toContainText('Service')
        await expect(page.getByTestId('form-input-income_account')).toContainText(CONSULTING_INCOME)
        const name = uniqueName(`Svc ${viewportName(page)}`)
        await field(page, 'name').fill(name)
        await field(page, 'price').fill('1250')
        await field(page, 'price').press('Tab')
        await expect(field(page, 'price')).toHaveValue('1,250.00')

        const insert = page.waitForRequest(
            r => r.method() === 'POST' && isRecordsUrl(new URL(r.url()))
        )
        await page.getByTestId('product-save-new').click()
        const body = (await insert).postDataJSON()
        expect(body.type).toBe('service')
        expect(body.price).toBe(125000)
        expect(body.name).toBe(name)
        expect(body.income_account).toEqual(expect.any(String))
        expect(body.income_account).not.toBe('')
        expect(body.form).toEqual(expect.any(String))
        expect(body.form).not.toBe('')

        // Save and new stays on a new form of the same type, emptied.
        await expect(title).toHaveText('New service')
        await expect.poll(() => new URL(page.url()).searchParams.get('type')).toBe('service')
        await expect(field(page, 'name')).toHaveValue('')
        await expect(field(page, 'price')).toHaveValue('')
        await expect(page.getByTestId('form-input-type')).toContainText('Service')

        await page.getByTestId('product-cancel').click()
        await expect(page.getByTestId('products-list')).toBeVisible()
        await searchProducts(page, name)
        const saved = productEntry(page, name)
        await expect(saved).toContainText('Service')
        await expect(saved).toContainText('$1,250.00')
    })

    test('changes Service to Non-inventory and shows the purchasing fields with the toggle (desktop)', async ({
        page,
    }) => {
        await openBooksAtDesktop(page)
        const title = page.getByTestId('product-title')
        const expense = page.getByTestId('form-input-expense_account')
        const expenseItems = selectItems(page, 'expense_account')

        await openNewProduct(page, 'service')
        const name = uniqueName(`Part ${viewportName(page)}`)
        const vendorPartNo = `VPN-${stampDigits()}`
        await field(page, 'name').fill(name)
        await field(page, 'vendor_part_no').fill(vendorPartNo)

        // A new Service starts not taxable; the user turns it on.
        await expect(taxableSwitch(page)).toBeVisible()
        await expect(taxableSwitch(page)).not.toBeChecked()
        await taxableSwitch(page).click()
        await expect(taxableSwitch(page)).toBeChecked()

        // Purchasing off: the default rule hides the purchase fields.
        for (const cell of purchaseCells(page)) await expect(cell).toHaveCount(0)
        await purchasesSwitch(page).click()
        for (const cell of purchaseCells(page)) await expect(cell).toBeVisible()

        // The expense default is 5000 Cost of goods sold; the user picks another account,
        // so the value kept below is the user's, not a default.
        await expense.click()
        await expect(expenseItems.first()).toHaveText('None')
        await expect(expenseItems.filter({ hasText: SOFTWARE })).not.toHaveCount(0)
        await expect(expenseItems.filter({ hasText: '1100 Accounts receivable' })).toHaveCount(0)
        await expect(expenseItems.filter({ hasText: '6900 Old Petty Cash' })).toHaveCount(0)
        await expenseItems.filter({ hasText: new RegExp(`^\\s*${SOFTWARE}\\s*$`) }).click()
        await expect(expenseItems).toHaveCount(0)
        await expect(expense).toContainText(SOFTWARE)

        await field(page, 'cost').fill('310')
        await field(page, 'cost').press('Tab')
        await expect(field(page, 'cost')).toHaveValue('310.00')

        // Changing the type keeps every value, the picked expense account too.
        await pickOption(page, 'type', 'Non-inventory')
        await expect(title).toHaveText('New non-inventory item')
        await expect(field(page, 'name')).toHaveValue(name)
        await expect(field(page, 'vendor_part_no')).toHaveValue(vendorPartNo)
        await expect(page.getByTestId('form-input-income_account')).toContainText(CONSULTING_INCOME)
        for (const cell of purchaseCells(page)) await expect(cell).toBeVisible()
        await expect(field(page, 'cost')).toHaveValue('310.00')
        await expect(expense).toContainText(SOFTWARE)
        await expect(taxableSwitch(page)).toBeChecked()

        // A new Non-inventory item would start taxable anyway, so only a change back to
        // Service (which starts not taxable) shows that the type keeps the user's value.
        await pickOption(page, 'type', 'Service')
        await expect(title).toHaveText('New service')
        await expect(taxableSwitch(page)).toBeChecked()
        await pickOption(page, 'type', 'Non-inventory')
        await expect(title).toHaveText('New non-inventory item')
        await expect(taxableSwitch(page)).toBeChecked()

        // Off hides the three; on again shows the values kept.
        await purchasesSwitch(page).click()
        for (const cell of purchaseCells(page)) await expect(cell).toHaveCount(0)
        await purchasesSwitch(page).click()
        await expect(field(page, 'cost')).toHaveValue('310.00')
        await expect(expense).toContainText(SOFTWARE)

        await page.getByTestId('product-save').click()
        await expectSavedToList(page)

        await openProduct(page, name)
        await expect(title).toHaveText('Edit non-inventory item')
        await expect(page.getByTestId('form-input-type')).toContainText('Non-inventory')
        await expect(field(page, 'cost')).toHaveValue('310.00')
        await expect(expense).toContainText(SOFTWARE)
        await expect(taxableSwitch(page)).toBeChecked()
        await page.getByTestId('product-cancel').click()
    })

    test('Save and new after a change to Non-inventory starts a new non-inventory item (desktop)', async ({
        page,
    }) => {
        await openBooksAtDesktop(page)
        const title = page.getByTestId('product-title')

        await openNewProduct(page, 'service')
        await expect(title).toHaveText('New service')
        await pickOption(page, 'type', 'Non-inventory')
        await expect(title).toHaveText('New non-inventory item')
        const name = uniqueName(`Kit ${viewportName(page)}`)
        await field(page, 'name').fill(name)

        const insert = page.waitForRequest(
            r => r.method() === 'POST' && isRecordsUrl(new URL(r.url()))
        )
        await page.getByTestId('product-save-new').click()
        expect((await insert).postDataJSON().type).toBe('non_inventory')

        // The next form starts from the saved type, not the type the URL was opened with.
        // The e2e book has no Product sales account, so the Non-inventory income default
        // falls back to the first active Income account.
        await expect.poll(() => new URL(page.url()).searchParams.get('type')).toBe('non_inventory')
        await expect(title).toHaveText('New non-inventory item')
        await expect(page.getByTestId('form-input-type')).toContainText('Non-inventory')
        await expect(field(page, 'name')).toHaveValue('')
        await expect(page.getByTestId('form-input-income_account')).toContainText(CONSULTING_INCOME)

        await page.getByTestId('product-cancel').click()
        await expectSavedToList(page)
        await searchProducts(page, name)
        await expect(productEntry(page, name)).toContainText('Non-inventory')
    })

    test('a failed accounts read on a new product shows an error, and Retry mounts the form (desktop)', async ({
        page,
    }) => {
        await openBooksAtDesktop(page)
        await openNewProduct(page, 'service')
        await expect.poll(() => new URL(page.url()).searchParams.get('type')).toBe('service')

        // The reload keeps the route, so the new route's accounts query is a fresh request
        // that the route refuses (a read-side fault; nothing is written).
        await page.route(ACCOUNTS, route =>
            route.fulfill({ status: 400, contentType: 'application/json', body: '{}' })
        )
        await page.reload()

        const retry = page.getByTestId('product-retry')
        await expect(productSurface(page).getByRole('alert')).toBeVisible()
        await expect(retry).toHaveText('Retry')
        await expect(page.getByTestId('product-loading')).toHaveCount(0)
        await expect(page.getByTestId('product-form')).toHaveCount(0)

        await page.unroute(ACCOUNTS)
        await retry.click()
        await expect(page.getByTestId('product-form')).toBeVisible()
        await expect(page.getByTestId('product-title')).toHaveText('New service')
        await expect(page.getByTestId('form-input-income_account')).toContainText(CONSULTING_INCOME)
        await expect(productSurface(page).getByRole('alert')).toHaveCount(0)
    })

    test('a failed access read on a new product shows an error, and Retry mounts the form (desktop)', async ({
        page,
    }) => {
        await openBooksAtDesktop(page)
        await openNewProduct(page, 'service')
        await expect.poll(() => new URL(page.url()).searchParams.get('type')).toBe('service')

        await page.route(ACCESS, route =>
            route.fulfill({ status: 400, contentType: 'application/json', body: '{}' })
        )
        await page.reload()

        const retry = page.getByTestId('product-retry')
        await expect(productSurface(page).getByRole('alert')).toContainText(
            'Could not check your access to Books'
        )
        await expect(retry).toHaveText('Retry')
        await expect(page.getByTestId('product-loading')).toHaveCount(0)
        await expect(page.getByTestId('product-form')).toHaveCount(0)

        await page.unroute(ACCESS)
        await retry.click()
        await expect(page.getByTestId('product-form')).toBeVisible()
        await expect(page.getByTestId('product-title')).toHaveText('New service')
        await expect(productSurface(page).getByRole('alert')).toHaveCount(0)
    })

    test('refuses values the save must not write: a bad amount and a duplicate name (desktop)', async ({
        page,
    }) => {
        await openBooksAtDesktop(page)
        const name = uniqueName(`Dup ${viewportName(page)}`)
        await createProduct(page, { type: 'service', name })

        await openNewProduct(page, 'service')
        let posts = 0
        page.on('request', request => {
            if (request.method() === 'POST' && isRecordsUrl(new URL(request.url()))) posts += 1
        })
        const nameCell = page.getByTestId('form-field-name')
        const priceCell = page.getByTestId('form-field-price')
        const price = field(page, 'price')

        // Name is required.
        await page.getByTestId('product-save').click()
        await expect(nameCell).toContainText('Name is required')
        await expect(page).toHaveURL(NEW_URL)

        // A malformed amount blocks the save, and the input keeps the typed text.
        const upper = name.toUpperCase()
        await field(page, 'name').fill(upper)
        await price.fill('abc')
        await page.getByTestId('product-save').click()
        await afterNextFrames(page)
        expect(posts).toBe(0)
        await expect(priceCell).toContainText('Enter an amount such as 1,250.00')
        await expect(price).toHaveValue('abc')
        await expect(page).toHaveURL(NEW_URL)

        // A negative amount blocks the save too.
        await price.fill('-5')
        await page.getByTestId('product-save').click()
        await afterNextFrames(page)
        expect(posts).toBe(0)
        await expect(priceCell).toContainText('Enter an amount of 0 or more')

        await price.fill('12')
        await price.press('Tab')
        await expect(priceCell).not.toContainText('Enter an amount such as 1,250.00')
        await expect(priceCell).not.toContainText('Enter an amount of 0 or more')

        // The server refuses the duplicate name (any case) on the Name field.
        await page.getByTestId('product-save').click()
        await expect.poll(() => posts).toBe(1)
        await expect(nameCell).toContainText(
            `A product or service named “${upper}” already exists.`
        )
        await expect(page.getByTestId('form-error-summary')).toBeHidden()
        await expect(productSurface(page)).toBeVisible()

        await page.getByTestId('product-cancel').click()
        await discardDialog(page).discard.click()
        await expect(page.getByTestId('products-list')).toBeVisible()
    })
})
