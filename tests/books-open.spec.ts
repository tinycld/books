// The app opens Books from the rail and with the keys `t` then `k`. Nothing here writes, so the tests share the server
// of the worker
import { expect, login, navigateToPackage, openSettings, test } from '@tinycld/core/e2e-helpers'

type Page = Parameters<typeof login>[0]

// Books opens on the dashboard of a book
const heading = (page: Page) => page.getByRole('heading', { name: 'Dashboard', exact: true })
const helpDialog = (page: Page) => page.getByRole('dialog', { name: 'Keyboard shortcuts' })

/** The key comes after a load of the entry of the package. The open list of shortcuts shows it then. */
async function waitForKey(page: Page) {
    // With Shift, as a person types a `?`
    await page.keyboard.press('Shift+?')
    await expect(helpDialog(page).getByText('Go to Books', { exact: true })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(helpDialog(page)).toHaveCount(0)
}

test('the app opens Books and shows its heading', async ({ page }) => {
    await login(page)
    await navigateToPackage(page, 'books')
    await expect(heading(page)).toBeVisible()
})

test('the keys t k open Books', async ({ page }) => {
    await login(page)
    await openSettings(page)
    await waitForKey(page)
    await page.keyboard.press('t')
    await page.keyboard.press('k')
    await expect(heading(page)).toBeVisible()
})
