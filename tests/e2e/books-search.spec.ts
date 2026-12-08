import { expect, type Page, test } from '@playwright/test'
import { login, navigateToPackage } from '@tinycld/core/e2e-helpers'
import { CUSTOMER_IDS, CUSTOMERS } from '../../tinycld/books/lib/customer-form-fixture'
import { PRODUCT_IDS, PRODUCTS } from '../../tinycld/books/lib/products-services-fixture'
import { bookUrl } from './book-path'
import { openInvoiceBySearch, saveInvoiceDraft, uniqueMemo } from './invoice-helpers'
import { openEntriesList } from './journal-entries-helpers'

// A Books hit of core's search palette opens in the book the server names for it
// (`fields.book`), by one navigation, with the book slug in the URL once. The e2e database
// has two books; these hits are all in `main`, the book already entered, so they show no
// "Opened in" notice. A hit from the second book, and its notice: phase 4's two-book e2e.
// Each test makes its own draft invoice with a unique memo, the term it searches for.

function seededCustomer() {
    const row = CUSTOMERS.find(c => c.id === CUSTOMER_IDS.harborview)
    if (!row) throw new Error('no Harborview in the customer fixture')
    return row.display_name
}

function seededProduct() {
    const row = PRODUCTS.find(p => p.id === PRODUCT_IDS.accessPoint)
    if (!row) throw new Error('no access point in the products fixture')
    return row.name
}

async function draftInvoice(page: Page, label: string) {
    const memo = uniqueMemo(label)
    const id = await saveInvoiceDraft(page, {
        customer: seededCustomer(),
        product: seededProduct(),
        memo,
    })
    return { memo, id }
}

// The invoice's own URL in the e2e book: one slug, then the record, nothing after.
function invoiceUrlOf(id: string) {
    return bookUrl(`invoices/${id}$`)
}

test.describe('Books search hits', () => {
    test('a Books search hit opens the record in the book, with no book notice', async ({
        page,
    }) => {
        await login(page)
        await navigateToPackage(page, 'books')
        const { memo, id } = await draftInvoice(page, 'Search hit in book')
        await openEntriesList(page)

        await openInvoiceBySearch(page, memo)
        await expect(page).toHaveURL(bookUrl('invoices/'))
        await expect(page).toHaveURL(invoiceUrlOf(id))
        await expect(page.getByText(/^Opened in /)).toHaveCount(0)
    })

    // From outside Books the palette names no book on screen, so the hit takes the server's
    // book; it must not stack a slug-less copy that the legacy route then sends on again.
    test('a Books search hit from outside Books opens in its book', async ({ page }) => {
        await login(page)
        await navigateToPackage(page, 'books')
        const { memo, id } = await draftInvoice(page, 'Search hit from help')
        await navigateToPackage(page, 'help')

        await openInvoiceBySearch(page, memo)
        await expect(page).toHaveURL(invoiceUrlOf(id))
        await expect(page.getByText(/^Opened in /)).toHaveCount(0)
    })
})
