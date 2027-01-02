// The ways into the register from the Chart of Accounts, and Back out of it. The accounts are the seeded ones. The spec
// writes nothing
import { expect, test } from '@tinycld/core/e2e-helpers'
import { SECOND_BOOK } from '../shared/seed-data/books'
import { bookPath } from './helpers/book'
import { accountRow, openSeededChart, panel, rowAction } from './helpers/chart'
import { accountIdOf, title } from './helpers/register'

const NAME = 'Business Checking'

// the address is the subject: which page is in the history, and that Back and forward reach it
test('the register opens from the row menu and the panel, and Back returns to the chart', async ({
    page,
}) => {
    await openSeededChart(page)
    const chart = bookPath('accounts', SECOND_BOOK.slug)
    const expectChart = async () => {
        await expect(page).toHaveURL(chart)
        await expect(page.getByTestId('account-search').filter({ visible: true })).toBeVisible()
        await expect(accountRow(page, NAME)).toBeVisible()
    }
    const id = await accountIdOf(page, NAME)
    const register = bookPath(`accounts/${id}`, SECOND_BOOK.slug)

    await rowAction(page, NAME, 'View register')
    await expect(title(page)).toContainText(NAME)
    await expect(page).toHaveURL(register)

    // Back goes back to the chart, and puts no second chart in the history
    await page.getByTestId('register-back').click()
    await expectChart()
    await expect(panel(page)).toHaveCount(0)
    await page.goBack()
    await expect(page).not.toHaveURL(register)
    await expect(title(page)).toHaveCount(0)
    await page.goForward()
    await expectChart()

    // After a reload there is no chart to go back to, and Back reaches it
    await rowAction(page, NAME, 'View register')
    await expect(title(page)).toContainText(NAME)
    await page.reload()
    await expect(title(page)).toContainText(NAME)
    await page.getByTestId('register-back').click()
    await expectChart()

    await accountRow(page, NAME).getByText(NAME).click()
    await page.getByTestId('account-panel-view-register').click()
    await expect(title(page)).toContainText(NAME)
    await expect(page).toHaveURL(register)
    await page.getByTestId('register-back').filter({ visible: true }).click()
    await expectChart()
})
