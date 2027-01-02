// The register of many lines, and of what another person does while it is open. The 650 lines are seeded (environment
// `test-registerlive`). The app has no screen yet that makes an entry, so the other person is a client in Node: the
// register in the page is what the spec tests. Each test leaves the balances as it found them
import {
    expect,
    type login,
    loginAs,
    navigateToPackage,
    serverSwitch,
    test,
} from '@tinycld/core/e2e-helpers'
import { SECOND_BOOK } from '../shared/seed-data/books'
import { BULK_TOTAL, REGISTER_LIVE_ENV, REGISTER_TODAY } from '../shared/seed-data/register'
import { accessRow, openSettingsSection, shown } from './helpers/book'
import { accountRow, showChart } from './helpers/chart'
import { draftElsewhere, postElsewhere } from './helpers/elsewhere'
import {
    accountIdOf,
    cards,
    moneyCents,
    openRegister,
    readRows,
    rows,
    startRegister,
    title,
} from './helpers/register'
import { controlSums, refuseSubs } from './helpers/socket'

test.use({ seedEnv: REGISTER_LIVE_ENV })

type Page = Parameters<typeof login>[0]

const WIDE = { width: 1440, height: 900 }
const ALL_ROWS = { width: 1440, height: 2000 }
const MUTED = /(^|\s)text-muted-foreground(\s|$)/

const endingCents = async (page: Page) =>
    moneyCents(await page.getByTestId('register-ending-balance').innerText())

const balancesByScreen = async (page: Page) => (await readRows(page)).map(row => row.balance)

/** From the chart of the seeded book, which it leaves shown. */
async function accountsOfChart(page: Page) {
    await startRegister(page, 'Business Checking')
    await page.getByTestId('register-back').click()
    return {
        checking: await accountIdOf(page, 'Business Checking'),
        income: await accountIdOf(page, 'Consulting Income'),
        bulk: await accountIdOf(page, 'Bulk Register'),
    }
}

/** Scrolls until the opening balance row is drawn: each page of the list is then loaded. */
async function scrollToStart(page: Page) {
    const opening = page.getByTestId('register-opening-row')
    await rows(page).first().hover()
    // One wait for each part of the list that comes, and not one wait for all its pages
    let last: string | undefined
    let isThere = false
    while (!isThere) {
        const before = last
        await expect
            .poll(
                async () => {
                    await page.mouse.wheel(0, 20_000)
                    isThere = await opening.isVisible()
                    last = (await readRows(page)).at(-1)?.id
                    return isThere || last !== before
                },
                { intervals: [100] }
            )
            .toBe(true)
    }
}

test('the register shows the right last balance for 650 lines', async ({ page }) => {
    await startRegister(page, 'Bulk Register')
    await expect.poll(() => endingCents(page)).toBe(BULK_TOTAL)
    await expect.poll(async () => (await balancesByScreen(page))[0]).toBe(BULK_TOTAL)

    // Oldest first, the last balance is at the end of the three pages of the list
    await page.getByTestId('register-sort-date').click()
    await expect(page.getByTestId('register-opening-row')).toBeVisible()
    await rows(page).first().hover()
    // One wait for each part of the list that comes, and not one wait for all its pages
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

test('a post of an earlier day changes the balances of a list of several pages', async ({
    page,
    server,
}) => {
    const accounts = await accountsOfChart(page)
    await openRegister(page, 'Bulk Register')
    await scrollToStart(page)
    await page.mouse.wheel(0, -100_000)
    await expect.poll(async () => (await balancesByScreen(page))[0]).toBe(BULK_TOTAL)

    const posted = await postElsewhere(server, {
        debit: accounts.bulk,
        credit: accounts.income,
        amount: 500,
        date: '2026-05-02',
    })
    await expect.poll(() => endingCents(page)).toBe(BULK_TOTAL + 500)
    await expect.poll(async () => (await balancesByScreen(page))[0]).toBe(BULK_TOTAL + 500)
    await posted.void()
    await expect.poll(() => endingCents(page)).toBe(BULK_TOTAL)

    // A day before the range changes the sum that the range starts from
    const opening = page.getByTestId('register-opening-balance')
    await expect(opening).toHaveText('$0.00')
    const before = await postElsewhere(server, {
        debit: accounts.bulk,
        credit: accounts.income,
        amount: 500,
        date: '2026-04-02',
    })
    await expect(opening).toHaveText('$5.00')
    await expect.poll(() => endingCents(page)).toBe(BULK_TOTAL + 500)
    await before.void()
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

test('a next page that is refused says so, is not asked again by itself, and comes on Retry', async ({
    page,
}) => {
    // A next page asks for more rows than the first one
    const next = await refuseSubs(
        page,
        frame => frame.collection === 'books/journal_lines' && (frame.limit ?? 0) > 201
    )
    await startRegister(page, 'Bulk Register')
    await rows(page).first().hover()
    const failure = page.getByText('More transactions did not load.')
    await expect
        .poll(async () => {
            await page.mouse.wheel(0, 20_000)
            return failure.isVisible()
        })
        .toBe(true)
    const asked = next.refused()
    await page.mouse.wheel(0, -2_000)
    await page.mouse.wheel(0, 20_000)
    await expect(failure).toBeInViewport()
    expect(next.refused()).toBe(asked)
    next.pass()
    await page.getByRole('button', { name: 'Retry' }).click()
    await expect(failure).toHaveCount(0)
    await scrollToStart(page)
})

/** Waits until the top line of the list is the same at two looks: a scroll to a line takes more than one frame. */
async function listAtRest(page: Page) {
    let last: string | undefined
    await expect
        .poll(
            async () => {
                const now = await page.getByTestId('register-list').evaluate(list => {
                    const { top } = list.getBoundingClientRect()
                    const lines = list.querySelectorAll(
                        '[data-testid^="register-row-"], [data-testid^="register-card-"]'
                    )
                    const shown = [...lines]
                        .map(line => ({ line, y: line.getBoundingClientRect().y }))
                        .filter(({ y }) => y >= top)
                        .sort((a, b) => a.y - b.y)
                    return `${shown[0]?.line.getAttribute('data-testid')} ${shown[0]?.y}`
                })
                const isSame = now === last
                last = now
                return isSame
            },
            { intervals: [250] }
        )
        .toBe(true)
}

/** A line near the top of the shown part of the list. */
async function lineInList(page: Page) {
    const list = await page.getByTestId('register-list').boundingBox()
    if (!list) throw new Error('no list')
    const ids = (await readRows(page)).map(row => row.id)
    const tops = await Promise.all(
        ids.map(async id => (await page.getByTestId(`register-row-${id}`).boundingBox())?.y ?? 0)
    )
    return ids[tops.findIndex(top => top > list.y + 60)] ?? ''
}

/** Opens and closes the entry of a line far down, which the register then keeps in view. */
async function openFarEntry(page: Page) {
    await expect(page.getByTestId('register-table')).toBeVisible()
    await expect(rows(page).first()).toBeVisible()
    const newest = (await readRows(page))[0]?.id
    await rows(page).first().hover()
    await page.mouse.wheel(0, 4_000)
    await expect(page.getByTestId(`register-row-${newest}`)).not.toBeInViewport()
    // A card is higher than a row, so the same offset would show other lines
    const id = await lineInList(page)
    await page.getByTestId(`register-row-${id}`).click()
    await expect(page.getByTestId('register-cards')).toBeVisible()
    await expect(page.getByTestId(`register-card-${id}`)).toBeInViewport()
    await page.getByTestId('register-drawer-close').click()
    await expect(page.getByTestId(`register-row-${id}`)).toBeInViewport()
    return { newest }
}

test('the opened entry stays in view when the drawer turns the table into cards', async ({
    page,
}) => {
    await startRegister(page, 'Bulk Register')
    await openFarEntry(page)
})

test('a register that was left forgets the entry that was opened in it', async ({ page }) => {
    await startRegister(page, 'Bulk Register')
    const { newest } = await openFarEntry(page)
    await page.getByTestId('register-back').click()
    await openRegister(page, 'Bulk Register')
    await expect(page.getByTestId(`register-row-${newest}`)).toBeInViewport()
    // To cards and back: a list that scrolls to a line at the first change is still there after the second one
    await page.setViewportSize({ width: 900, height: 900 })
    await expect(cards(page).first()).toBeVisible()
    await listAtRest(page)
    await page.setViewportSize(WIDE)
    await expect(page.getByTestId('register-table')).toBeVisible()
    await listAtRest(page)
    await expect(page.getByTestId(`register-row-${newest}`)).toBeInViewport()
})

test('the balances are muted while the sums are read again', async ({ page, server }) => {
    const sums = await controlSums(page)
    const accounts = await accountsOfChart(page)
    await openRegister(page, 'Business Checking')
    const ending = page.getByTestId('register-ending-balance')
    const opening = page.getByTestId('register-opening-balance')
    const balance = rows(page)
        .first()
        .getByTestId(/^register-cell-balance-/)
    await expect(ending).not.toHaveClass(MUTED)
    const before = await endingCents(page)
    const box = await ending.boundingBox()

    sums.hold()
    const posted = await postElsewhere(server, {
        debit: accounts.checking,
        credit: accounts.income,
        amount: 1_111,
    })
    await expect.poll(sums.held).toBeGreaterThan(0)
    await expect(ending).toHaveClass(MUTED)
    await expect(opening).toHaveClass(MUTED)
    await expect(balance).toHaveClass(MUTED)
    await expect(balance).toHaveText(/\$/)
    expect(await ending.boundingBox()).toEqual(box)

    sums.pass()
    await expect.poll(() => endingCents(page)).toBe(before + 1_111)
    await expect(ending).not.toHaveClass(MUTED)
    await expect(balance).not.toHaveClass(MUTED)
    await posted.void()
})

test('sums that are not read again say so, and Retry reads them', async ({ page, server }) => {
    const sums = await controlSums(page)
    const accounts = await accountsOfChart(page)
    await openRegister(page, 'Business Checking')
    await expect(rows(page).first()).toBeVisible()
    const before = await endingCents(page)

    sums.refuse()
    const posted = await postElsewhere(server, {
        debit: accounts.checking,
        credit: accounts.income,
        amount: 2_222,
    })
    const stale = page.getByTestId('register-stale')
    await expect(stale).toContainText('The balances did not update')
    sums.pass()
    await stale.getByRole('button', { name: 'Retry' }).click()
    await expect(stale).toHaveCount(0)
    await expect.poll(() => endingCents(page)).toBe(before + 2_222)
    await posted.void()
})

// The order of the lines of one day today. The owner was asked whether it must be the order of the posts
const ONE_DAY_NEWEST_FIRST = ['Made second', 'Made first']

test('a draft shows only after its post, and a day keeps the order in which its entries were made', async ({
    page,
    server,
}) => {
    const accounts = await accountsOfChart(page)
    await openRegister(page, 'Business Checking')
    await expect(rows(page).first()).toBeVisible()
    const sides = { debit: accounts.checking, credit: accounts.income }
    const first = await draftElsewhere(server, { ...sides, amount: 101, memo: 'Made first' })
    const second = await draftElsewhere(server, { ...sides, amount: 102, memo: 'Made second' })
    const made = rows(page).filter({ hasText: /Made (first|second)/ })
    await expect(made).toHaveCount(0)

    await second.post()
    await expect(made).toHaveCount(1)
    await expect(made).toContainText('Made second')
    await first.post()
    await expect(made).toContainText(ONE_DAY_NEWEST_FIRST)

    const number = await rows(page)
        .filter({ hasText: 'Made first' })
        .getByTestId(/^register-cell-ref-/)
        .innerText()
    await first.void()
    await expect(
        rows(page)
            .filter({ hasText: `Void reversal of ${number}` })
            .filter({ hasText: '$1.01' })
    ).toHaveCount(1)
    await second.void()
})

/** From a page of the shown book, as its owner. Gives the id of the person. */
async function chooseAccess(page: Page, email: string, field: 'level' | 'book-role', to: string) {
    await openSettingsSection(page, 'access')
    const { userId } = await accessRow(page, email)
    await shown(page, `books-settings-access-${field}-${userId}`).click()
    await page.getByTestId(`books-settings-access-${field}-${userId}-${to}`).click()
    return userId
}

/** The reader, on the register of Business Checking in a browser of its own. */
async function openAsReader(
    theirs: Page,
    reader: { email: string; password: string },
    role: 'member' | 'guest'
) {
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
    // The list draws its rows over several frames, and the earlier tests of the file leave lines in the account. So the
    // window holds all rows, and the opening balance row, the last one, says that each one is drawn
    await theirs.setViewportSize(ALL_ROWS)
    await expect(theirs.getByTestId('register-opening-row')).toBeVisible()
}

for (const role of ['member', 'guest'] as const) {
    test(`a post of another person comes in and the balance follows, for a ${role} who only reads`, async ({
        page,
        browser,
        server,
        newMember,
    }) => {
        const reader = await newMember(role)
        const accounts = await accountsOfChart(page)
        const userId = await chooseAccess(page, reader.email, 'book-role', 'read_only')
        await expect(shown(page, `books-settings-access-chip-${userId}`)).toHaveText('Read-only')

        const context = await browser.newContext()
        const theirs = await context.newPage()
        await openAsReader(theirs, reader, role)
        const before = await endingCents(theirs)
        const count = (await balancesByScreen(theirs)).length

        const posted = await postElsewhere(server, {
            debit: accounts.checking,
            credit: accounts.income,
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

test('a register that is open shows nothing more after the access goes away', async ({
    page,
    browser,
    newMember,
}) => {
    const reader = await newMember('member')
    await accountsOfChart(page)
    await chooseAccess(page, reader.email, 'book-role', 'read_only')
    const context = await browser.newContext()
    const theirs = await context.newPage()
    await openAsReader(theirs, reader, 'member')

    // The default level of the book is no access, so a member with no role of the book has none
    const userId = await chooseAccess(page, reader.email, 'book-role', 'default')
    await expect(shown(page, `books-settings-access-chip-${userId}`)).toHaveText('No access')
    await expect(rows(theirs)).toHaveCount(0)
    await expect(theirs.getByTestId('register-ending-balance')).toHaveCount(0)
    await context.close()
})
