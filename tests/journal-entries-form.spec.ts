// The form of a new journal entry: its lines, its amounts, its totals and its keys
import { expect, layoutSizeOf, type login, PHONE, test } from '@tinycld/core/e2e-helpers'
import { shown } from './helpers/book'
import {
    ACCOUNTS,
    fillLine,
    findItem,
    listItems,
    makeDraft,
    openJournal,
    openNewEntry,
    uniqueName,
} from './helpers/journal'

type Page = Parameters<typeof login>[0]

const lineRows = (page: Page) => page.getByTestId(/^entry-line-\d+$/).filter({ visible: true })

async function start(page: Page, viewport?: { width: number; height: number }) {
    await openJournal(page)
    if (viewport) await page.setViewportSize(viewport)
    await openNewEntry(page)
}

for (const [sizeName, viewport] of [
    ['desktop', undefined],
    ['phone', PHONE],
] as const) {
    test(`line menu: move down carries every field without remount, move up restores, delete removes (${sizeName})`, async ({
        page,
    }) => {
        await start(page, viewport)
        // On a phone a focused field opens the keyboard over the form
        const date = shown(page, 'entry-date')
        if (viewport) await expect(date).not.toBeFocused()
        else await expect(date).toBeFocused()
        await fillLine(page, 0, { account: ACCOUNTS.checking, debit: '$10.00', memo: 'first' })
        await fillLine(page, 1, { account: ACCOUNTS.equity, credit: '$10.00', memo: 'second' })
        await shown(page, 'entry-line-0').evaluate(element => {
            element.dataset.kept = '1'
        })

        await shown(page, 'entry-line-menu-0').click()
        await page.getByRole('menuitem', { name: 'Move down', exact: true }).click()

        await expect(shown(page, 'entry-line-1')).toHaveAttribute('data-kept', '1')
        await expect(shown(page, 'entry-line-account-0')).toContainText(ACCOUNTS.equity)
        await expect(shown(page, 'entry-line-credit-0')).toHaveValue('$10.00')
        await expect(shown(page, 'entry-line-debit-0')).toHaveValue('')
        await expect(shown(page, 'entry-line-memo-0')).toHaveValue('second')
        await expect(shown(page, 'entry-line-account-1')).toContainText(ACCOUNTS.checking)
        await expect(shown(page, 'entry-line-memo-1')).toHaveValue('first')

        await shown(page, 'entry-line-menu-1').click()
        await page.getByRole('menuitem', { name: 'Move up', exact: true }).click()
        await expect(shown(page, 'entry-line-account-0')).toContainText(ACCOUNTS.checking)
        await expect(shown(page, 'entry-line-account-1')).toContainText(ACCOUNTS.equity)

        await shown(page, 'entry-line-menu-1').click()
        await page.getByRole('menuitem', { name: 'Delete line', exact: true }).click()
        await expect(lineRows(page)).toHaveCount(1)

        const screen = await layoutSizeOf(shown(page, 'entry-screen'))
        expect(screen.width).toBeLessThanOrEqual(page.viewportSize()?.width ?? 0)
        expect(
            await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
        ).toBe(true)
    })
}

test("the date fields open core's calendar and a picked day fills the field", async ({ page }) => {
    await start(page)
    await expect(shown(page, 'entry-date')).toBeFocused()
    const now = new Date()
    const month = String(now.getMonth() + 1).padStart(2, '0')
    const firstOfMonth = `${now.getFullYear()}-${month}-01`
    // A day of the calendar is named by its long date
    const name = new Date(now.getFullYear(), now.getMonth(), 1).toLocaleDateString('en-US', {
        weekday: 'long',
        month: 'long',
        day: 'numeric',
        year: 'numeric',
    })

    for (const field of ['entry-date', 'entry-auto-reverse']) {
        await shown(page, `${field}-open`).click()
        await page.getByLabel(name, { exact: true }).first().click()
        await expect(shown(page, field)).toHaveValue(firstOfMonth)
    }
})

test('amount cells: one side only, formatted on blur', async ({ page }) => {
    await start(page)
    const debit = shown(page, 'entry-line-debit-0')
    const credit = shown(page, 'entry-line-credit-0')

    await debit.fill('100')
    await credit.fill('50')
    await expect(debit).toHaveValue('')
    await expect(credit).toHaveValue('50')

    await debit.fill('25')
    await expect(credit).toHaveValue('')

    await debit.fill('1234.5')
    await debit.blur()
    await expect(debit).toHaveValue('$1,234.50')

    await debit.fill('$1,234.5')
    await debit.blur()
    await expect(debit).toHaveValue('$1,234.50')
})

test('totals: negative, out of balance, in balance, too large', async ({ page }) => {
    await start(page)
    const status = shown(page, 'entry-balance-status')

    await shown(page, 'entry-line-debit-0').fill('-5')
    await shown(page, 'entry-line-debit-0').blur()
    await expect(status).toHaveText('Check the amounts')

    await fillLine(page, 0, { account: ACCOUNTS.checking, debit: '$400.00' })
    await fillLine(page, 1, { account: ACCOUNTS.equity, credit: '$350.00' })
    await expect(shown(page, 'entry-total-debits')).toHaveText('$400.00')
    await expect(shown(page, 'entry-total-credits')).toHaveText('$350.00')
    await expect(status).toHaveText('Out of balance by $50.00')

    await fillLine(page, 1, { credit: '$400.00' })
    await expect(status).toHaveText('In balance')
    await expect(shown(page, 'entry-big-total')).toHaveText('$400.00')

    await fillLine(page, 0, { debit: '$50,000,000,000,000.00' })
    await fillLine(page, 1, { debit: '$50,000,000,000,000.00' })
    await expect(status).toContainText('Too large')
    await expect(shown(page, 'entry-big-total')).not.toHaveText('$0.00')
})

test('account picker lists active accounts as "number name"', async ({ page }) => {
    await start(page)
    await shown(page, 'entry-line-account-0').click()
    const option = (name: string) => page.getByRole('menuitem', { name })
    await expect(option(ACCOUNTS.checking)).toHaveCount(1)
    await expect(option('Old Petty Cash')).toHaveCount(0)
    await expect(option('Design Tools')).toHaveCount(1)
    await option(ACCOUNTS.checking).click()
    await expect(shown(page, 'entry-line-account-0')).toContainText(ACCOUNTS.checking)
})

test('the memo field is multi-line', async ({ page }) => {
    await start(page)
    const memo = shown(page, 'entry-memo')
    await memo.click()
    await page.keyboard.type('first')
    await page.keyboard.press('Enter')
    await page.keyboard.type('second')
    await expect(memo).toBeFocused()
    await expect(memo).toHaveValue('first\nsecond')
})

test('Enter in the last memo adds a line and focuses its account', async ({ page }) => {
    await start(page)
    await shown(page, 'entry-line-memo-1').press('Enter')
    await expect(lineRows(page)).toHaveCount(3)
    await expect
        .poll(() =>
            shown(page, 'entry-line-account-2').evaluate(element =>
                element.contains(document.activeElement)
            )
        )
        .toBe(true)
})

test('a wide window never shows a line as a card, and the inputs of a line are in one row', async ({
    page,
}) => {
    const memo = uniqueName('Wide lines')
    await openJournal(page)
    await makeDraft(page, memo)
    await findItem(page, memo)
    // Each render counts: the card of one moment is the fault
    await page.evaluate(() => {
        new MutationObserver(() => {
            for (const line of document.querySelectorAll<HTMLElement>(
                '[data-testid="entry-line-0"]'
            )) {
                if (line.innerText.includes('Debit')) document.body.dataset.sawCard = 'yes'
            }
        }).observe(document.body, { subtree: true, childList: true })
    })
    await listItems(page, memo).click()
    await expect(shown(page, 'entry-line-debit-0')).toHaveValue('$10.00')
    await expect(page.locator('body')).not.toHaveAttribute('data-saw-card')
    const debit = shown(page, 'entry-line-debit-0')
    await expect(debit).toHaveCSS('text-align', 'right')
    await expect(debit).toHaveCSS('height', '44px')
})
