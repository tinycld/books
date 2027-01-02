// The header of the register, and its states: empty, empty range, loading, failed and not found. The rows are seeded
// (environment `test-register`), because the app has no screen yet that makes an entry. The refused and held loads come
// from the socket of the page, because no user can cause them from the screen
import { expect, type login, test } from '@tinycld/core/e2e-helpers'
import { REGISTER_ENV } from '../shared/seed-data/register'
import { shown } from './helpers/book'
import { accountRow, createAccount, openSeededChart, rowAction, uniqueName } from './helpers/chart'
import {
    chooseRange,
    openRegister,
    openRegisterChart,
    rows,
    startRegister,
    title,
} from './helpers/register'
import { refuseSubs } from './helpers/socket'

test.use({ seedEnv: REGISTER_ENV })

type Page = Parameters<typeof login>[0]

/** Holds or refuses each load of journal lines until `pass`. Call it before the page loads the app. */
async function controlLineLoads(page: Page, mode: 'hold' | 'refuse') {
    let isControlled = true
    const held: string[] = []
    let send = (_message: string) => {}
    await page.routeWebSocket('**/ws', socket => {
        const server = socket.connectToServer()
        send = message => server.send(message)
        socket.onMessage(message => {
            const text = String(message)
            const { t, id, collection } = JSON.parse(text)
            if (!isControlled || t !== 'sub' || collection !== 'books/journal_lines') {
                server.send(message)
            } else if (mode === 'hold') held.push(text)
            else socket.send(JSON.stringify({ t: 'error', id, code: 'forbidden', message: 'no' }))
        })
    })
    return {
        pass: () => {
            isControlled = false
            for (const message of held.splice(0)) send(message)
        },
    }
}

test("the header shows the account's number, name, type and detail, and the parent and inactive labels only when they apply", async ({
    page,
}) => {
    await startRegister(page, 'Business Checking')
    await expect(title(page)).toContainText('1000')
    await expect(title(page)).toContainText('Bank · Checking')
    await expect(page.getByTestId('register-range')).toContainText('This month')
    await expect(page.getByTestId('register-parent-note')).toHaveCount(0)
    await expect(page.getByTestId('register-inactive')).toHaveCount(0)

    await openRegister(page, 'Software Subscriptions')
    await expect(shown(page, 'register-parent-note')).toContainText('Own transactions only')

    await shown(page, 'books-nav-accounts').click()
    await page.getByTestId('account-show-inactive').click()
    await rowAction(page, 'Old Petty Cash', 'View register')
    await expect(title(page)).toContainText('Old Petty Cash')
    await expect(shown(page, 'register-inactive')).toContainText('Inactive')
})

test('an empty range keeps the opening balance and offers the fiscal year', async ({ page }) => {
    // Its one line is of April, and the clock of the page is in May
    await startRegister(page, 'Business Savings')
    const empty = page.getByTestId('register-empty-range')
    await expect(empty).toContainText('No transactions in this range')
    await expect(page.getByTestId('register-opening-balance')).toHaveText('$250.00')
    await expect(page.getByTestId('register-ending-balance')).toHaveText('$250.00')

    await page.getByTestId('register-show-fiscal-year').click()
    await expect(page.getByTestId('register-range')).toContainText('This fiscal year')
    await expect(empty).toHaveCount(0)
    await expect(rows(page)).toHaveCount(1)
    await chooseRange(page, 'Last month')
    await expect(rows(page)).toHaveCount(1)
})

test('an account with only a draft entry shows the empty state', async ({ page }) => {
    await startRegister(page, 'Draft Only Income')
    await expect(page.getByTestId('register-empty')).toContainText('No transactions yet')
    await expect(rows(page)).toHaveCount(0)
})

test('shows the loading state while journal lines are held', async ({ page }) => {
    const loads = await controlLineLoads(page, 'hold')
    await startRegister(page, 'Business Checking')
    await expect(page.getByTestId('register-loading')).toBeVisible()
    loads.pass()
    await expect(rows(page)).toHaveCount(6)
    await expect(page.getByTestId('register-loading')).toHaveCount(0)
})

test('shows an error and recovers on Retry', async ({ page }) => {
    const loads = await controlLineLoads(page, 'refuse')
    await startRegister(page, 'Business Checking')
    const failure = page.getByTestId('register-error')
    await expect(failure).toContainText('Could not load this register')
    loads.pass()
    await page.getByTestId('register-retry').click()
    await expect(rows(page)).toHaveCount(6)
    await expect(failure).toHaveCount(0)
})

test('shows an error and recovers on Retry when the entries of the lines fail to load', async ({
    page,
}) => {
    const entries = await refuseSubs(
        page,
        frame => frame.collection === 'books/journal_entries'
    )
    await startRegister(page, 'Business Checking')
    await expect(page.getByTestId('register-error')).toContainText('Could not load this register')
    entries.pass()
    await page.getByTestId('register-retry').click()
    await expect(rows(page)).toHaveCount(6)
    await expect(rows(page).filter({ hasText: 'Journal entry' }).first()).toBeVisible()
})

test('a number-less account shows just its name, then not found after it is deleted elsewhere', async ({
    page,
    browser,
}) => {
    await openRegisterChart(page)
    const name = uniqueName('Gone')
    await createAccount(page, { name })
    await openRegister(page, name)
    await expect(title(page)).toHaveText(`${name}Expense · Utilities`)
    await expect(page.getByTestId('register-empty')).toBeVisible()

    const context = await browser.newContext()
    const theirs = await context.newPage()
    await openSeededChart(theirs)
    await rowAction(theirs, name, 'Delete')
    await theirs.getByRole('dialog').getByRole('button', { name: 'Delete', exact: true }).click()
    await expect(accountRow(theirs, name)).toHaveCount(0)
    await context.close()

    await expect(page.getByTestId('register-not-found')).toContainText(
        'This account does not exist'
    )
    await expect(rows(page)).toHaveCount(0)
    await page.getByTestId('register-back').click()
    await expect(page.getByTestId('account-search').filter({ visible: true })).toBeVisible()
})
