// The balances of the chart, of the posted rows that the seed writes. "The chart shows a balance after a post of
// another person" waits for the post (task A1.4): no screen and no function posts yet
import { expect, test } from '@tinycld/core/e2e-helpers'
import { accountRow, openSeededChart } from './helpers/chart'

test('each account shows the balance of its posted lines on its normal side', async ({ page }) => {
    await openSeededChart(page)
    const balanceOf = (name: string) => accountRow(page, name).getByTestId(/^account-balance-/)
    await expect(balanceOf('Business Checking')).toHaveText('$1,005.00')
    await expect(balanceOf("Owner's Equity")).toHaveText('$2,500.00')
    await expect(balanceOf('Rent')).toHaveText('$1,200.00')
    await expect(balanceOf('Consulting Income')).toHaveText('$0.00')
    await expect(balanceOf('Design Tools')).toHaveText('$45.00')

    // A parent shows its own balance when it is open, and the sum when it is folded
    await expect(balanceOf('Software Subscriptions')).toHaveText('$0.00')
    await page.getByRole('button', { name: 'Collapse Software Subscriptions' }).click()
    await expect(balanceOf('Software Subscriptions')).toHaveText('$45.00')
})
