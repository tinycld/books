// The register of many lines, and of lines that another person posts while it is open. The 2,000 lines are seeded
// (environment `test-register`). The app has no screen yet that makes an entry, so the other person is a client in Node
// that saves a draft and posts it as a signed-in user: the register in the page is what the spec tests
import { randomUUID } from 'node:crypto'
import {
    expect,
    type login,
    loginAs,
    navigateToPackage,
    newUserId,
    ownerOf,
    type TestServer,
    test,
} from '@tinycld/core/e2e-helpers'
import { SECOND_BOOK } from '../shared/seed-data/books'
import { BULK_TOTAL, REGISTER_ENV, REGISTER_TODAY } from '../shared/seed-data/register'
import { accessRow, openSettingsSection, shown } from './helpers/book'
import { accountRow, showChart } from './helpers/chart'
import { accountIdOf, moneyCents, readRows, rows, startRegister, title } from './helpers/register'

test.use({ seedEnv: REGISTER_ENV })

type Page = Parameters<typeof login>[0]

/** The version of the protocol of the socket that this client speaks. Another one is refused. */
const PROTOCOL = 9

/** One call of a function of the server on a socket of its own. */
function callAs(server: TestServer, token: string, name: string, args: unknown) {
    const socket = new WebSocket(`${server.url.replace(/^http/, 'ws')}/ws`)
    return new Promise<void>((resolve, reject) => {
        socket.addEventListener('open', () =>
            socket.send(JSON.stringify({ t: 'hello', protocol: PROTOCOL, token }))
        )
        socket.addEventListener('error', () => reject(new Error('the socket failed')))
        socket.addEventListener('message', event => {
            const answer = JSON.parse(String(event.data))
            if (answer.t === 'ready') {
                socket.send(JSON.stringify({ t: 'call', id: '1', name, args }))
            } else if (answer.t === 'callResult' && answer.ok) resolve()
            else if (answer.t === 'callResult' || answer.t === 'error') {
                reject(new Error(`the server refused: ${event.data}`))
            }
        })
    }).finally(() => socket.close())
}

interface Posting {
    debit: string
    credit: string
    amount: number
}

/** A posted entry of another person, on the day of the clock of the page. */
async function postElsewhere(server: TestServer, { debit, credit, amount }: Posting) {
    const auth = await ownerOf(server)
    const book = String((await server.records.get('books/accounts', debit))?.book)
    const entry = newUserId()
    const line = (account: string, sides: { debit: number; credit: number }, position: number) => ({
        op: 'insert',
        collection: 'books/journal_lines',
        row: { id: newUserId(), book, entry, account, position, ...sides },
    })
    const date = REGISTER_TODAY.slice(0, 10)
    const row = { id: entry, book, date, doc_type: 'journal', origin: 'manual', memo: 'Live' }
    const response = await auth.fetch('/api/ferrobase/v1/records/write', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': randomUUID() },
        body: JSON.stringify({
            ops: [
                { op: 'insert', collection: 'books/journal_entries', row },
                line(debit, { debit: amount, credit: 0 }, 1),
                line(credit, { debit: 0, credit: amount }, 2),
            ],
        }),
    })
    expect(response.status, await response.text()).toBe(200)
    const token = String(await auth.accessToken())
    const revision = Number((await server.records.get('books/journal_entries', entry))?.revision)
    await callAs(server, token, 'books.postEntry', { id: entry, revision })
    return { void: () => callAs(server, token, 'books.voidEntry', { id: entry }) }
}

const endingCents = async (page: Page) =>
    moneyCents(await page.getByTestId('register-ending-balance').innerText())

const balancesByScreen = async (page: Page) => (await readRows(page)).map(row => row.balance)

test('the register shows the right last balance for 2,000 lines', async ({ page }) => {
    await startRegister(page, 'Bulk Register')
    await expect.poll(() => endingCents(page)).toBe(BULK_TOTAL)
    await expect.poll(async () => (await balancesByScreen(page))[0]).toBe(BULK_TOTAL)

    // Oldest first, the last balance is at the end of ten pages of the list
    await page.getByTestId('register-sort-date').click()
    await expect(page.getByTestId('register-opening-row')).toBeVisible()
    await rows(page).first().hover()
    await expect
        .poll(
            async () => {
                await page.mouse.wheel(0, 20_000)
                return (await balancesByScreen(page)).at(-1)
            },
            { intervals: [100] }
        )
        .toBe(BULK_TOTAL)
})

async function grantReadOnly(page: Page, email: string) {
    await openSettingsSection(page, 'access')
    const { userId } = await accessRow(page, email)
    await shown(page, `books-settings-access-book-role-${userId}`).click()
    await page.getByTestId(`books-settings-access-book-role-${userId}-read_only`).click()
    await expect(shown(page, `books-settings-access-chip-${userId}`)).toHaveText('Read-only')
}

for (const role of ['member', 'guest'] as const) {
    test(`a post of another person comes in and the balance follows, for a ${role} who only reads`, async ({
        page,
        browser,
        server,
        newMember,
    }) => {
        const reader = await newMember(role)
        await startRegister(page, 'Business Checking')
        await page.getByTestId('register-back').click()
        const checking = await accountIdOf(page, 'Business Checking')
        const income = await accountIdOf(page, 'Consulting Income')
        await grantReadOnly(page, reader.email)

        const context = await browser.newContext()
        const theirs = await context.newPage()
        await theirs.clock.setFixedTime(new Date(REGISTER_TODAY))
        await loginAs(theirs, reader.email, reader.password)
        await navigateToPackage(theirs, 'books')
        // A guest has only the book of the role, so there is no switcher
        if (role === 'member') {
            await shown(theirs, 'books-book-switcher').click()
            await theirs.getByTestId(`books-book-switcher-item-${SECOND_BOOK.slug}`).click()
        }
        await expect(shown(theirs, `books-book-stack-${SECOND_BOOK.slug}`)).toBeVisible()
        await showChart(theirs)
        await accountRow(theirs, 'Business Checking').getByText('Business Checking').click()
        await theirs.getByTestId('account-panel-view-register').click()
        await expect(title(theirs)).toContainText('Business Checking')
        await expect.poll(async () => (await balancesByScreen(theirs)).length).toBeGreaterThan(5)
        const before = await endingCents(theirs)
        const count = (await balancesByScreen(theirs)).length

        const posted = await postElsewhere(server, {
            debit: checking,
            credit: income,
            amount: 1_234,
        })
        await expect.poll(() => endingCents(theirs)).toBe(before + 1_234)
        await expect.poll(async () => (await balancesByScreen(theirs)).length).toBe(count + 1)
        await expect.poll(async () => (await balancesByScreen(theirs))[0]).toBe(before + 1_234)

        await posted.void()
        await expect.poll(() => endingCents(theirs)).toBe(before)
        await expect.poll(async () => (await balancesByScreen(theirs))[0]).toBe(before)
        await context.close()
    })
}
