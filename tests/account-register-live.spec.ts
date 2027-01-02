// The register of many lines, and of lines that another person posts while it is open. The 2,000 lines are seeded
// (environment `test-registerlive`). The app has no screen yet that makes an entry, so the other person is a client in Node
// that saves a draft and posts it as a signed-in user: the register in the page is what the spec tests
import { randomUUID } from 'node:crypto'
import {
    expect,
    type login,
    loginAs,
    navigateToPackage,
    newUserId,
    ownerOf,
    serverSwitch,
    type TestServer,
    test,
} from '@tinycld/core/e2e-helpers'
import { SECOND_BOOK } from '../shared/seed-data/books'
import { BULK_TOTAL, REGISTER_LIVE_ENV, REGISTER_TODAY } from '../shared/seed-data/register'
import { accessRow, openSettingsSection, shown } from './helpers/book'
import { accountRow, showChart } from './helpers/chart'
import { accountIdOf, moneyCents, readRows, rows, startRegister, title } from './helpers/register'

test.use({ seedEnv: REGISTER_LIVE_ENV })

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
// raw write: no screen makes a journal entry yet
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
    // One wait for each part of the list that comes, and not one wait for all ten pages
    let last: number | undefined
    while (last !== BULK_TOTAL) {
        const before = last
        await expect
            .poll(
                async () => {
                    await page.mouse.wheel(0, 20_000)
                    last = (await balancesByScreen(page)).at(-1)
                    return last !== before
                },
                { intervals: [100] }
            )
            .toBe(true)
    }
})

test('a next page that waits for the server says so, and comes when the server is back', async ({
    page,
}) => {
    const server = await serverSwitch(page)
    await startRegister(page, 'Bulk Register')
    await expect(rows(page).first()).toBeVisible()
    await server.start()
    // The start of the text of `useNextPageWait`: a spec cannot import the module, which loads the client
    const wait = page.getByText('Waiting for the server. The next items come')
    await rows(page).first().hover()
    // The app calls the server down after checks that are seconds apart by its clock, which stands still here
    let now = Date.parse(REGISTER_TODAY)
    const passTime = async () => {
        now += 30_000
        await page.clock.setFixedTime(now)
    }
    await expect
        .poll(async () => {
            await passTime()
            await page.mouse.wheel(0, 20_000)
            return wait.isVisible()
        })
        .toBe(true)
    await server.stop()
    await expect
        .poll(async () => {
            await passTime()
            return wait.count()
        })
        .toBe(0)
})

/** A line near the top of the shown part of the list, and whether the list is away from its start. */
async function lineInList(page: Page) {
    const list = await page.getByTestId('register-list').boundingBox()
    if (!list) throw new Error('no list')
    const found = await readRows(page)
    const ids = found.map(row => row.id)
    const tops = await Promise.all(
        ids.map(async id => (await page.getByTestId(`register-row-${id}`).boundingBox())?.y ?? 0)
    )
    const at = tops.findIndex(top => top > list.y + 60)
    return { id: ids[at] ?? '', scrolled: tops[0] !== undefined && tops[0] < list.y }
}

test('the opened entry stays in view when the drawer turns the table into cards', async ({
    page,
}) => {
    await startRegister(page, 'Bulk Register')
    await expect(page.getByTestId('register-table')).toBeVisible()
    await rows(page).first().hover()
    await page.mouse.wheel(0, 4_000)
    await expect.poll(async () => (await lineInList(page)).scrolled).toBe(true)
    // A card is higher than a row, so the same offset would show other lines
    const { id } = await lineInList(page)
    await page.getByTestId(`register-row-${id}`).click()
    await expect(page.getByTestId('register-cards')).toBeVisible()
    await expect(page.getByTestId(`register-card-${id}`)).toBeInViewport()
    await page.getByTestId('register-drawer-close').click()
    await expect(page.getByTestId(`register-row-${id}`)).toBeInViewport()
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
