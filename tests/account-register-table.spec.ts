// The table of the register and its order. The rows are seeded (environment `test-register`), because the app has no
// screen yet that makes an entry. The spec writes nothing
import { expect, test } from '@tinycld/core/e2e-helpers'
import {
    CHECKING_ENDING,
    CHECKING_OPENING,
    REGISTER_ENV,
    REGISTER_MEMOS,
} from '../shared/seed-data/register'
import {
    cellOf,
    expectRunningBalance,
    moneyCents,
    readRows,
    rowByMemo,
    rows,
    startRegister,
} from './helpers/register'

test.use({ seedEnv: REGISTER_ENV })

test("the table shows each seeded entry's cells: plain, split, void, reversal and corrected", async ({
    page,
}) => {
    await startRegister(page, 'Business Checking')
    await expect(page.getByTestId('register-table')).toBeVisible()
    await expect(rows(page)).toHaveCount(6)

    const sale = (column: string) => cellOf(page, REGISTER_MEMOS.sale, column)
    await expect(await sale('ref')).toHaveText(/\d/)
    await expect(await sale('type')).toHaveText('Journal entry')
    await expect(await sale('account')).toHaveText('Consulting Income')
    await expect(await sale('debit')).toHaveText('$1,250.00')
    await expect(await sale('credit')).toHaveText('')
    await expect(await cellOf(page, REGISTER_MEMOS.split, 'account')).toHaveText('-Split-')
    await expect(await cellOf(page, REGISTER_MEMOS.split, 'credit')).toHaveText('$300.00')
    await expect(await cellOf(page, REGISTER_MEMOS.voided, 'type')).toContainText('Void')
    // The reversal names the number of the entry that was voided
    const voided = await rows(page)
        .filter({ hasText: REGISTER_MEMOS.voided })
        .filter({ hasNotText: 'Void reversal' })
        .getByTestId(/^register-cell-ref-/)
        .innerText()
    await expect(rows(page).filter({ hasText: `Void reversal of ${voided}` })).toHaveCount(1)
    await expect(await cellOf(page, REGISTER_MEMOS.corrected, 'type')).toHaveText('Journal entry')
    await expect(rowByMemo(page, REGISTER_MEMOS.draft)).toHaveCount(0)
})

test('sorting by date reverses rows and moves the opening row, and running balances chain from opening to ending', async ({
    page,
}) => {
    await startRegister(page, 'Business Checking')
    await expect(rows(page)).toHaveCount(6)
    await expect(page.getByTestId('register-opening-balance')).toHaveText(CHECKING_OPENING)
    await expect(page.getByTestId('register-ending-balance')).toHaveText(CHECKING_ENDING)
    const opening = page.getByTestId('register-opening-row')
    const openingTop = async () => (await opening.boundingBox())?.y ?? 0

    const newest = await readRows(page)
    expect(newest.map(row => row.day)).toEqual(newest.map(row => row.day).sort((a, b) => b - a))
    expectRunningBalance(newest, 'newest')
    expect(newest[0]?.balance).toBe(moneyCents(CHECKING_ENDING))
    const first = newest.at(-1)
    expect(first?.balance).toBe(
        moneyCents(CHECKING_OPENING) + (first?.debit ?? 0) - (first?.credit ?? 0)
    )
    expect(await openingTop()).toBeGreaterThan((await rows(page).last().boundingBox())?.y ?? 0)

    await page.getByTestId('register-sort-date').click()
    await expect
        .poll(async () => (await readRows(page)).map(row => row.id))
        .toEqual(newest.map(row => row.id).reverse())
    const oldest = await readRows(page)
    expectRunningBalance(oldest, 'oldest')
    expect(await openingTop()).toBeLessThan((await rows(page).first().boundingBox())?.y ?? 0)

    await page.getByTestId('register-sort-date').click()
    await expect
        .poll(async () => (await readRows(page)).map(row => row.id))
        .toEqual(newest.map(row => row.id))
})
