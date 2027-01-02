// The entry of a row of the register: on a phone, on a wide window and on a window between them. The rows are seeded
// (environment `test-register`), because the app has no screen yet that makes an entry. The spec writes nothing
import { expect, PHONE, test } from '@tinycld/core/e2e-helpers'
import { REGISTER_ENV, REGISTER_MEMOS } from '../shared/seed-data/register'
import { layoutFaults } from './helpers/layout'
import {
    cardByMemo,
    cards,
    chooseRange,
    drawer,
    drawerLines,
    field,
    openRegister,
    rowByMemo,
    rows,
    SELECTED,
    startRegister,
} from './helpers/register'

const TABLET = { width: 900, height: 1000 }
const MONEY = /^-?\$[\d,]+\.\d{2}$/

test.use({ seedEnv: REGISTER_ENV })

test('phone: the register lists cards and a card opens its entry in the bottom drawer', async ({
    page,
}) => {
    await startRegister(page, 'Business Checking')
    await page.setViewportSize(PHONE)

    await expect(cards(page)).toHaveCount(6)
    await expect(rows(page)).toHaveCount(0)
    const sale = cardByMemo(page, REGISTER_MEMOS.sale)
    await expect(sale).toContainText('May 12, 2026')
    await expect(sale).toContainText('Consulting Income')
    await expect(sale).toContainText('Debit')
    await expect(sale).toContainText('Journal entry')
    await expect(sale.getByText(MONEY)).toHaveCount(2)
    await expect(cardByMemo(page, REGISTER_MEMOS.split)).toContainText('-Split-')
    await expect(cards(page).filter({ hasText: 'Void reversal of' })).toHaveCount(1)
    await expect(cards(page).filter({ hasText: REGISTER_MEMOS.draft })).toHaveCount(0)

    const opening = page.getByTestId('register-opening-card')
    await expect(opening.getByText(MONEY)).toHaveCount(1)
    const openingBox = await opening.boundingBox()
    const lastBox = await cards(page).last().boundingBox()
    expect(openingBox?.y).toBeGreaterThan(lastBox?.y ?? Number.POSITIVE_INFINITY)

    const split = cardByMemo(page, REGISTER_MEMOS.split)
    await split.click()
    await expect(page.getByRole('dialog', { name: /Entry/ })).toBeVisible()
    await expect(split).toHaveClass(SELECTED)
    await expect(field(page, 'date')).toContainText('May 13, 2026')
    await expect(field(page, 'number')).toContainText(/\d/)
    await expect(field(page, 'type')).toContainText('Journal entry')
    await expect(field(page, 'status')).toContainText('Posted')
    await expect(field(page, 'memo')).toContainText(REGISTER_MEMOS.split)
    await expect(drawerLines(page)).toHaveCount(3)
    const checking = drawerLines(page).filter({ hasText: 'Business Checking' })
    await expect(checking).toContainText('$300.00')
    await expect(checking).toHaveClass(SELECTED)
    await expect(drawerLines(page).filter({ hasText: 'Rent' })).toContainText('$200.00')
    await expect(drawerLines(page).filter({ hasText: 'Rent' })).not.toHaveClass(SELECTED)

    await page.getByTestId('register-drawer-close').click()
    await expect(drawer(page)).toHaveCount(0)
    await expect(split).not.toHaveClass(SELECTED)

    // The voided entry itself, not its reversal
    await cards(page)
        .filter({ hasText: REGISTER_MEMOS.voided })
        .filter({ hasNotText: 'Void reversal' })
        .click()
    await expect(field(page, 'status')).toContainText('Void')
    await page.getByTestId('register-drawer-close').click()
    await expect(drawer(page)).toHaveCount(0)
    await cardByMemo(page, REGISTER_MEMOS.sale).click()
    await expect(field(page, 'memo')).toContainText(REGISTER_MEMOS.sale)
    await expect(drawer(page)).toHaveCount(1)
})

test('desktop: the inline drawer shows the clicked or keyed row and closes on range change', async ({
    page,
}) => {
    await startRegister(page, 'Business Checking')
    const sale = rowByMemo(page, REGISTER_MEMOS.sale)
    const memo = field(page, 'memo')
    await sale.click()

    await expect(page.getByRole('complementary', { name: /Entry/ })).toBeVisible()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(page.getByTestId('register-drawer-backdrop')).toHaveCount(0)
    await expect(memo).toContainText(REGISTER_MEMOS.sale)
    await expect(drawerLines(page)).toHaveCount(2)
    // Beside the drawer the list is too narrow for the columns, so it draws cards
    await expect(page.getByTestId('register-cards')).toBeVisible()
    await expect(page.getByTestId('register-table')).toHaveCount(0)
    await expect(cardByMemo(page, REGISTER_MEMOS.sale)).toHaveClass(SELECTED)

    await cardByMemo(page, REGISTER_MEMOS.split).click()
    await expect(memo).toContainText(REGISTER_MEMOS.split)
    await expect(drawerLines(page)).toHaveCount(3)

    await page.keyboard.press('Escape')
    await expect(drawer(page)).toHaveCount(0)
    await expect(page.getByTestId('register-table')).toBeVisible()
    await expect(rowByMemo(page, REGISTER_MEMOS.split)).not.toHaveClass(SELECTED)

    await sale.focus()
    await page.keyboard.press('Enter')
    await expect(memo).toContainText(REGISTER_MEMOS.sale)
    await page.getByTestId('register-drawer-close').click()
    await expect(drawer(page)).toHaveCount(0)
    await rowByMemo(page, REGISTER_MEMOS.split).focus()
    await page.keyboard.press(' ')
    await expect(memo).toContainText(REGISTER_MEMOS.split)

    await chooseRange(page, 'Last fiscal year')
    await expect(page.getByTestId('register-empty-range')).toBeVisible()
    await expect(drawer(page)).toHaveCount(0)
    await chooseRange(page, 'This month')
    await expect(rowByMemo(page, REGISTER_MEMOS.sale)).toBeVisible()
    await expect(drawer(page)).toHaveCount(0)
    await expect(rowByMemo(page, REGISTER_MEMOS.split)).not.toHaveClass(SELECTED)
})

test('tablet: the drawer is an overlay with a backdrop', async ({ page }) => {
    await startRegister(page, 'Business Checking')
    await page.setViewportSize(TABLET)
    await expect(page.getByTestId('register-cards')).toBeVisible()
    await expect(page.getByTestId('register-table')).toHaveCount(0)
    await cardByMemo(page, REGISTER_MEMOS.sale).click()
    await expect(page.getByRole('dialog', { name: /Entry/ })).toBeVisible()
    await expect(page.getByTestId('register-drawer-backdrop')).toBeVisible()
})

test('no cell overlaps the next one and the money is inside, at each width', async ({ page }) => {
    await startRegister(page, 'Business Checking')
    const sizes = [1440, 1024, 900, 390].map(width => ({ width, height: 900 }))
    for (const size of sizes) {
        await page.setViewportSize(size)
        await expect.poll(() => layoutFaults(page), `at ${size.width}`).toEqual([])
    }
    await page.setViewportSize({ width: 1440, height: 900 })
    await expect(page.getByTestId('register-table')).toBeVisible()
    // The first frame after a change of the width, before the app has measured it
    await expect.poll(() => layoutFaults(page)).toEqual([])
    expect(await layoutFaults(page, 700), 'first frame at 700').toEqual([])

    await rowByMemo(page, REGISTER_MEMOS.sale).click()
    await expect.poll(() => layoutFaults(page), 'beside the drawer').toEqual([])
    for (const size of sizes.slice(1)) {
        await page.setViewportSize(size)
        await expect.poll(() => layoutFaults(page), `open at ${size.width}`).toEqual([])
    }
})

test('the drawer takes the focus and gives it back to its row, inline and over the list', async ({
    page,
}) => {
    await startRegister(page, 'Business Checking')
    const close = page.getByTestId('register-drawer-close')
    const isInDrawer = () =>
        page.evaluate(() =>
            Boolean(
                document.activeElement?.closest('[data-testid="register-entry-drawer"]') ??
                    document.activeElement?.querySelector('[data-testid="register-entry-drawer"]')
            )
        )

    await rowByMemo(page, REGISTER_MEMOS.sale).focus()
    await page.keyboard.press('Enter')
    await expect.poll(isInDrawer, 'inline').toBe(true)
    await page.keyboard.press('Escape')
    await expect(drawer(page)).toHaveCount(0)
    await expect(rowByMemo(page, REGISTER_MEMOS.sale)).toBeFocused()

    await page.setViewportSize(TABLET)
    const card = cardByMemo(page, REGISTER_MEMOS.split)
    await card.focus()
    await page.keyboard.press('Enter')
    await expect.poll(isInDrawer, 'over the list').toBe(true)
    await close.click()
    await expect(drawer(page)).toHaveCount(0)
    await expect(card).toBeFocused()
})

test('desktop: a change of the order closes the entry, and the focus goes to the order', async ({
    page,
}) => {
    await startRegister(page, 'Business Checking')
    await rowByMemo(page, REGISTER_MEMOS.sale).click()
    await expect(drawer(page)).toHaveCount(1)
    await page.getByTestId('register-sort-date').click()
    await expect(drawer(page)).toHaveCount(0)
    await expect(page.getByTestId('register-sort-date')).toBeFocused()
    // The table again, and no entry that opens by itself
    await expect(page.getByTestId('register-table')).toBeVisible()
    await expect(drawer(page)).toHaveCount(0)
    await expect(rowByMemo(page, REGISTER_MEMOS.sale)).not.toHaveClass(SELECTED)
})

test('desktop: an open entry does not follow you to another register or back', async ({ page }) => {
    await startRegister(page, 'Business Checking')
    await rowByMemo(page, REGISTER_MEMOS.sale).click()
    await expect(field(page, 'memo')).toContainText(REGISTER_MEMOS.sale)

    await openRegister(page, 'Consulting Income')
    await expect(drawer(page)).toHaveCount(0)

    await openRegister(page, 'Business Checking')
    await expect(rowByMemo(page, REGISTER_MEMOS.sale)).toBeVisible()
    await expect(drawer(page)).toHaveCount(0)
    await expect(rowByMemo(page, REGISTER_MEMOS.sale)).not.toHaveClass(SELECTED)
})
