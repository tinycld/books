import { expect, type Locator, type Page, test } from '@playwright/test'
import { openEntriesList, searchEntries } from './journal-entries-helpers'
import { tabTo } from './keyboard-helpers'
import {
    bookAccountId,
    seedPostedBill,
    seedPostedBillPayment,
    seedVendor,
} from './ledger-seed-helpers'
import {
    BILL_PAYMENT_URL,
    billPaymentIdFromUrl,
    CHECKING,
    DESKTOP,
    localDay,
    moneyCents,
    payBillsRow,
    payBillsRowAmount,
    replacesUrl,
    searchToBillPayment,
    shown,
} from './pay-bills-helpers'
import { isDisabled, openBooks, uniqueName } from './record-form-helpers'
import { expectRecordUrl } from './record-key-helpers'

// Editing a posted bill payment (spec §3.6, §3.11) from the keyboard only: the read view's E
// opens Pay Bills in edit mode with the vendor fixed and the original's rows paid; Tab, Enter
// and ⌥↵ change the rows; ⌘↵ saves a correction that keeps the number and voids the
// original. Each test makes its own vendor, bills and payments; no seeded bill or bill
// payment is read. Desktop only: the phone runs the same edit logic.
//
// The vendor, its bills and the payments a test edits are written with PocketBase REST calls
// as the signed-in test user (ledger-seed-helpers.ts): the server applies the same rules and
// posting as for the forms, which have their own specs (bill-form*, pay-bills-create).
// Made through the forms here, they took most of the 30 s budget on a slow CI runner. The
// edit, its save and the refusal stay UI-driven.

const ROWS = '[data-testid^="entries-row-"]:not([data-testid^="entries-row-menu-"])'
const MONEY = /^\$[\d,]+\.\d{2}$/
// The cents of the three bills, due in 10, 20 and 30 days, so Pay Bills lists them in this
// order.
const BILL_CENTS = [30_000, 20_000, 15_000]

type Bill = { id: string; number: string }

// A new vendor with three posted bills ($300.00, $200.00, $150.00), and a posted bill
// payment by bank transfer from 1000 Business Checking of bill 1 in part ($100.00) and bill 2
// in full.
async function seedPaidBills(page: Page) {
    const name = uniqueName('Payee')
    const vendorId = await seedVendor(page, name, { track1099: false })
    const account = await bookAccountId(page, '6200')
    const bills: Bill[] = []
    for (const [index, cents] of BILL_CENTS.entries()) {
        const due = await localDay(page, 10 * (index + 1))
        bills.push(await seedPostedBill(page, { vendor: vendorId, account, cents, due }))
    }
    const [first, second, third] = bills
    const original = await seedPostedBillPayment(page, {
        vendor: vendorId,
        method: 'bank_transfer',
        lines: [
            { bill: first.id, cents: 10_000 },
            { bill: second.id, cents: 20_000 },
        ],
    })
    return { vendor: { id: vendorId, name }, first, second, third, original }
}

function paymentMemo(...bills: Bill[]) {
    return `Payment of ${bills.map(bill => `Bill ${bill.number}`).join(', ')}`
}

// The entries list row typed Bill payment with this status.
function billPaymentEntryRow(page: Page, status: RegExp) {
    return page
        .locator(ROWS)
        .filter({
            has: page.locator('[data-testid^="entries-cell-type-"]', { hasText: /^Bill payment$/ }),
        })
        .filter({ has: page.locator('[data-testid^="entries-status-"]', { hasText: status }) })
}

async function entryIdOf(row: Locator) {
    return ((await row.getAttribute('data-testid')) ?? '').replace(/^entries-row-/, '')
}

// Tab until the target has focus, past the stops between (a disabled Vendor filter may or
// may not be one); at most `limit` presses.
async function tabUntil(page: Page, target: Locator, limit: number) {
    for (let press = 0; press < limit; press++) {
        await page.keyboard.press('Tab')
        if (await target.evaluate(el => el === document.activeElement)) return
    }
    await expect(target).toBeFocused()
}

test.describe('pay-bills: keyboard edit', () => {
    test('a bill payment is edited from the keyboard as a correction that keeps its number', async ({
        page,
    }) => {
        await openBooks(page, DESKTOP)
        const { vendor, first, second, third, original } = await seedPaidBills(page)
        const { number } = original

        // Journal Entries: the payment's entry, by its memo; Open goes to the payment.
        await openEntriesList(page)
        await searchEntries(page, paymentMemo(first, second))
        const posted = billPaymentEntryRow(page, /^Posted$/)
        await expect(posted).toHaveCount(1)
        const postedEntryId = await entryIdOf(posted)
        await expect(page.getByTestId(`entries-cell-number-${postedEntryId}`)).toHaveText(number)
        await page.getByTestId(`entries-row-menu-${postedEntryId}`).click()
        await page.getByTestId('entries-menu-open').click()
        await expect(page).toHaveURL(BILL_PAYMENT_URL)
        expect(await billPaymentIdFromUrl(page)).toBe(original.id)
        await expect(shown(page, 'bill-payment-title')).toHaveText(`Bill payment ${number}`)

        // From here no click. E opens edit mode: the vendor fixed, rows 1 and 2 paid as
        // before (row 2, now at a zero balance, open for its whole original amount), row 3
        // open; Paid from has focus.
        await page.keyboard.press('e')
        await expect(page).toHaveURL(replacesUrl(original.id))
        await expect(shown(page, 'pay-bills-title')).toHaveText(`Edit bill payment ${number}`)
        const vendorFilter = page.getByTestId('pay-bills-vendor-filter')
        await expect(vendorFilter).toContainText(vendor.name)
        await expect.poll(() => isDisabled(vendorFilter)).toBe(true)
        const amount1 = payBillsRowAmount(page, first.id)
        const amount2 = payBillsRowAmount(page, second.id)
        const amount3 = payBillsRowAmount(page, third.id)
        await expect(amount1).toHaveValue('100.00')
        await expect(amount2).toHaveValue('200.00')
        await expect(payBillsRow(page, second.id).getByText(MONEY)).toHaveText([
            '$200.00',
            '$200.00',
        ])
        await expect(amount3).toHaveValue('')
        const paidFrom = page.getByTestId('pay-bills-paid-from')
        await expect(paidFrom).toBeFocused()
        await expect(paidFrom).toContainText(CHECKING)
        await expect(page.getByTestId('pay-bills-method')).toContainText('Bank transfer')

        // Tab to row 1, change its amount; Enter to row 2, ⌥↵ clears it; Enter to row 3,
        // ⌥↵ pays it in full.
        await tabTo(page, page.getByTestId('pay-bills-date'))
        await tabTo(page, page.getByTestId('pay-bills-date-open'))
        await tabTo(page, page.getByTestId('pay-bills-method'))
        await tabUntil(page, amount1, 4)
        await page.keyboard.type('120.00')
        await page.keyboard.press('Enter')
        await expect(amount2).toBeFocused()
        await page.keyboard.press('Alt+Enter')
        await expect(amount2).toHaveValue('')
        await page.keyboard.press('Enter')
        await expect(amount3).toBeFocused()
        await page.keyboard.press('Alt+Enter')
        await expect(amount3).toHaveValue('150.00')
        await expect(amount1).toHaveValue('120.00')

        // "Payment <n> now" gives back the original's $300.00: New balance is Current balance
        // + $300.00 − $270.00.
        await expect(page.getByTestId('pay-bills-original-now')).toContainText(
            `Payment ${number} now`
        )
        await expect(page.getByTestId('pay-bills-original-now')).toContainText('$300.00')
        await expect(page.getByTestId('pay-bills-figure')).toContainText('$270.00')
        const current = moneyCents(await page.getByTestId('pay-bills-current-balance').innerText())
        await expect
            .poll(async () =>
                moneyCents(await page.getByTestId('pay-bills-new-balance').innerText())
            )
            .toBe(current + 30_000 - 27_000)

        // ⌘↵ saves: the correction's read view, the same number, bills 1 and 3 paid.
        await page.keyboard.press('ControlOrMeta+Enter')
        await expect(page).toHaveURL(BILL_PAYMENT_URL)
        expect(await billPaymentIdFromUrl(page)).not.toBe(original.id)
        await expect(shown(page, 'bill-payment-title')).toHaveText(`Bill payment ${number}`)
        await expect(shown(page, 'bill-payment-badge')).toHaveText('Posted')
        await expect(shown(page, `bill-payment-applied-${first.id}`)).toContainText('$120.00')
        await expect(shown(page, `bill-payment-applied-${third.id}`)).toContainText('$150.00')
        await expect(shown(page, `bill-payment-applied-${second.id}`)).toHaveCount(0)

        // The original, by search: Void, replaced by the correction, no Edit or Void.
        await searchToBillPayment(
            page,
            vendor.name,
            `Bill payment ${number} (void) · ${vendor.name}`
        )
        await expectRecordUrl(page, 'bill-payments', original.id)
        await expect(shown(page, 'bill-payment-replaced-by')).toHaveText(
            `Replaced by ${number} (edited)`
        )
        await expect(shown(page, 'bill-payment-badge')).toHaveText('Void')
        await expect(shown(page, 'bill-payment-read-entry')).toBeVisible()
        await expect(shown(page, 'bill-payment-read-edit')).toHaveCount(0)
        await expect(shown(page, 'bill-payment-read-void')).toHaveCount(0)
    })

    test("a correction's entry reopens edit mode from Journal Entries, where no bill paid is refused", async ({
        page,
    }) => {
        await openBooks(page, DESKTOP)
        const { vendor, first, second, third, original } = await seedPaidBills(page)
        const { number } = original
        // The correction the first test makes from the keyboard: bill 1 at $120.00, bill 3 in
        // full.
        const correction = await seedPostedBillPayment(page, {
            vendor: vendor.id,
            method: 'bank_transfer',
            lines: [
                { bill: first.id, cents: 12_000 },
                { bill: third.id, cents: 15_000 },
            ],
            replaces: original.id,
        })
        expect(correction.number).toBe(number)

        // Journal Entries: the original's entry is Void, with its number.
        await openEntriesList(page)
        await searchEntries(page, paymentMemo(first, second))
        const voided = billPaymentEntryRow(page, /^Void$/)
        await expect(voided).toHaveCount(1)
        await expect(page.getByTestId(`entries-cell-number-${await entryIdOf(voided)}`)).toHaveText(
            number
        )

        // The correction's entry has no Reverse; its Edit reopens edit mode, where clearing
        // every row and ⌘↵ is refused.
        await searchEntries(page, paymentMemo(first, third))
        const posted = billPaymentEntryRow(page, /^Posted$/)
        await expect(posted).toHaveCount(1)
        const correctionEntryId = await entryIdOf(posted)
        await page.getByTestId(`entries-row-menu-${correctionEntryId}`).click()
        await expect(page.getByTestId('entries-menu-reverse')).toHaveCount(0)
        await page.getByTestId('entries-menu-edit').click()
        await expect(page).toHaveURL(replacesUrl(correction.id))
        await expect(shown(page, 'pay-bills-title')).toHaveText(`Edit bill payment ${number}`)
        await expect(page.getByTestId('pay-bills-paid-from')).toBeFocused()
        await expect(payBillsRowAmount(page, first.id)).toHaveValue('120.00')
        await page.keyboard.press('Alt+Backspace')
        await expect(payBillsRowAmount(page, first.id)).toHaveValue('')
        await expect(payBillsRowAmount(page, third.id)).toHaveValue('')
        await page.keyboard.press('ControlOrMeta+Enter')
        await expect(page.getByTestId('pay-bills-error-summary')).toContainText(
            'Select at least one bill to pay.'
        )
        await expect(page).toHaveURL(replacesUrl(correction.id))
    })
})
