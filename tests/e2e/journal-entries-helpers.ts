import { expect, type Locator, type Page, type Request, type Route } from '@playwright/test'
import { login, navigateToPackage } from '@tinycld/core/e2e-helpers'
import {
    DESKTOP,
    isPhone,
    makeAccountInactive,
    openChart,
    PHONE,
    showListsHub,
} from './account-register-helpers'
import { BOOK_SLUG, bookUrl } from './book-path'
import { pressBooksNav } from './books-nav-helpers'
import { shownTestId } from './shown-test-id'

// Shared by the journal-entries e2e specs. Entries are made by driving the form,
// never by raw PocketBase writes. `createPostedEntry` and `createDraftEntry`
// press `entry-post` / `entry-save-draft` (checkpoint 6); the checkpoint 5 spec
// does not call them.

export { DESKTOP, isPhone, PHONE }

export type LineInput = {
    account?: string
    debit?: string
    credit?: string
    memo?: string
    // A customer's or vendor's display name, picked in the line's Name picker.
    name?: string
}

export type EntryInput = {
    memo: string
    amount: string
    debitAccount: string
    creditAccount: string
}

// Account labels as the picker shows them: 'number name'.
export const ACCOUNT_LABELS = {
    checking: '1000 Business Checking',
    equity: "3000 Owner's Equity",
} as const

// From the Books landing, the dashboard (desktop sidebar; phone: the Lists hub, then its
// card), or the Lists hub, to the entries list.
export async function openEntriesList(page: Page) {
    // A fresh page may reopen Books at its last route (the list, or an entry),
    // and pressing the nav item over either would stack a second screen.
    const entries = page.getByTestId('entries-screen')
    const back = page.getByTestId('entry-back')
    const listCard = page.getByTestId('books-list-card-entries')
    // The dashboard is the root of the Books stack: it stays mounted, hidden, under every
    // screen the sidebar opens (the Chart, Banking, Taxes, …).
    const root = page.getByTestId('dashboard-screen')
    const dashboard = root.filter({ visible: true })
    // Reports run on the Books route, so a fresh page of a context that last showed a
    // report reopens Books on it, with no dashboard under it: the report is then the
    // screen on top, and the desktop sidebar press below pushes the list over it.
    const report = page.locator('[data-testid="report-screen"], [data-testid="report-builder"]')
    // Wait on a screen, never on a desktop sidebar item: it shows on every Books route,
    // so it cannot say which screen a lazy route is about to mount. The Lists hub keeps its
    // cards mounted but hidden on desktop, so there its attached card is the signal. The
    // stack root, the dashboard, is attached at any visibility on every other Books screen,
    // so its attached node is the signal there; a visible-only dashboard cannot match under
    // a pushed screen. A record opened from the list (an entry, transfer, bill or expense)
    // keeps the list mounted but hidden under it, ahead of the record's Back in the DOM, so
    // only the visible one of the two is the screen on top.
    await expect(entries.or(back).or(listCard).or(root).or(report).first()).toBeAttached()
    if (!(await listCard.count()) && !(await root.count())) {
        await expect(
            entries.or(back).or(dashboard).or(report).filter({ visible: true }).first()
        ).toBeVisible()
    }
    const shown = shownEntries(page)
    if (await shown.isVisible()) return
    if (isPhone(page)) await showListsHub(page)
    // A record pushed over another record keeps the lower one mounted but hidden, with its
    // own Back: only the visible Back is the screen on top, and one press must reach the list.
    const shownBack = back.filter({ visible: true }).first()
    if (await shownBack.isVisible()) {
        await shownBack.click()
        await expect(shown).toBeVisible()
        return
    }
    if (isPhone(page)) await listCard.click()
    else await pressBooksNav(page, 'entries')
    await expect(shown).toBeVisible()
}

// The Journal Entries screen on top. A Back from a record that was not opened from the list
// replaces that record with a new list, so the stack can hold a second, hidden list under it.
export function shownEntries(page: Page): Locator {
    return page.getByTestId('entries-screen').filter({ visible: true })
}

// The entries list must be open. Searches it under All dates. The default range, This fiscal
// year, follows the fiscal start month, which books-settings.spec.ts and the setup wizard spec
// change on the shared DB. That change starts a new list query, which unmounts the rows, and
// a row menu open on one of them, until it loads. All dates does not depend on that month.
export async function searchEntries(page: Page, text: string) {
    const list = shownEntries(page)
    const range = list.getByTestId('entries-range')
    if (!(await range.innerText()).includes('All dates')) {
        await range.click()
        await page.getByRole('menuitem', { name: 'All dates', exact: true }).click()
        await expect(range).toContainText('All dates')
    }
    await list.getByTestId('entries-search').fill(text)
}

// Books must already be open (login + navigateToPackage). Presses New journal
// entry in the list; on a phone the list's button is the same `entries-new`.
export async function openNewEntry(page: Page) {
    await openEntriesList(page)
    await shownTestId(page, 'entries-new').filter({ visible: true }).click()
    await expect(shownTestId(page, 'entry-title').filter({ visible: true })).toHaveText(
        'New journal entry'
    )
}

// The account picker is core SelectInput: a dropdown whose trigger is the element
// with the `entry-line-account-<i>` test id. It shows the selected "number name"
// label, or 'Choose account'. Menu items are portaled and sub-accounts are indented,
// so items match by trimmed text.
export async function chooseAccount(page: Page, index: number, label: string) {
    await shownTestId(page, `entry-line-account-${index}`).click()
    await page.getByRole('menuitem', { name: label, exact: true }).click()
}

// The Name picker is a Books SearchPicker: its trigger is `entry-line-name-<i>`, its search
// field takes the focus when it opens, and its options are `entry-line-name-option-<kind>:<id>`.
// The option is matched by its exact text: a substring would also match a longer name.
export async function chooseName(page: Page, index: number, name: string) {
    await shownTestId(page, `entry-line-name-${index}`).click()
    const search = page.locator('input:focus')
    await expect(search).toBeVisible()
    await search.fill(name)
    await page
        .locator(
            '[data-testid^="entry-line-name-option-customer:"], [data-testid^="entry-line-name-option-vendor:"]'
        )
        .filter({ has: page.getByText(name, { exact: true }) })
        .click()
    await expect(shownTestId(page, `entry-line-name-${index}`)).toContainText(name)
}

async function typeAmount(field: Locator, value: string) {
    await field.fill(value)
    await field.blur()
}

export async function fillLine(page: Page, index: number, line: LineInput) {
    if (line.account) await chooseAccount(page, index, line.account)
    if (line.name) await chooseName(page, index, line.name)
    if (line.debit) await typeAmount(shownTestId(page, `entry-line-debit-${index}`), line.debit)
    if (line.credit) await typeAmount(shownTestId(page, `entry-line-credit-${index}`), line.credit)
    if (line.memo) await shownTestId(page, `entry-line-memo-${index}`).fill(line.memo)
}

async function fillEntry(page: Page, entry: EntryInput) {
    await shownTestId(page, 'entry-memo').fill(entry.memo)
    await fillLine(page, 0, { account: entry.debitAccount, debit: entry.amount })
    await fillLine(page, 1, { account: entry.creditAccount, credit: entry.amount })
}

// Books must already be open. Leaves the page on the posted entry's read-only view.
export async function createPostedEntry(page: Page, entry: EntryInput): Promise<void> {
    await openNewEntry(page)
    await fillEntry(page, entry)
    await postOpenEntry(page)
}

// Posts the entry open on the page and waits for the server to commit it. The read-only view
// shows the optimistic state first; the number comes only from the server's answer.
export async function postOpenEntry(page: Page) {
    await shownTestId(page, 'entry-post').click()
    await expect(shownTestId(page, 'entry-read-only')).toBeVisible()
    await expect(shownTestId(page, 'entry-title')).toHaveText(/^Journal entry JE-\d+$/)
}

// The open entry's number, from its title ("Journal entry JE-12" or "Edit JE-12").
export async function postedEntryNumber(page: Page): Promise<string> {
    const title = (await shownTestId(page, 'entry-title').innerText()).trim()
    return title.replace(/^(Journal entry|Edit) /, '')
}

// Books must already be open. Leaves the page on the saved draft's view.
export async function createDraftEntry(page: Page, entry: EntryInput): Promise<void> {
    await openNewEntry(page)
    await fillEntry(page, entry)
    await shownTestId(page, 'entry-save-draft').click()
    // The new-entry form shows the same Draft badge, so only the saved draft's own title (the
    // new screen is replaced by `entries/<id>`) says the save finished and the form remounted.
    await expect(shownTestId(page, 'entry-title')).toHaveText('Journal entry')
    await expect(shownTestId(page, 'entry-badge')).toHaveText('Draft')
}

// A second page of this session (another tab), in Books at the first page's viewport size.
// The post-login redirect lands on the first installed package: when that is not Books,
// the Books rail link reopens this session's last Books route, which is the screen the
// first page has open (a form, a record). A caller whose next helper starts from the Lists
// hub, its own list or its own record names that list's routes in `startsOn`: the page
// then leaves any other screen for the hub (leaveForListsHub), at the desktop size that
// shows the sidebar, before it takes the first page's size.
export async function openOtherBooksPage(page: Page, startsOn?: readonly string[]): Promise<Page> {
    const other = await page.context().newPage()
    await login(other)
    await navigateToPackage(other, 'books')
    if (startsOn) await leaveForListsHub(other, startsOn)
    const size = page.viewportSize()
    if (size) await other.setViewportSize(size)
    return other
}

// Takes a page that openOtherBooksPage reopened on another Books screen (not the Lists hub
// and not one of `segments`, the routes of the list a helper opens next) to the Lists hub,
// through the desktop sidebar. On the hub or on those routes it does nothing: the open
// helpers start there, and a nav press over them would stack a second screen. Books lands
// on the dashboard: a page on `…/books/main/dashboard`, or on the bare `/a/books` or
// `/a/books/main` before its redirect, goes to the hub with showListsHub once the
// dashboard shows.
async function leaveForListsHub(page: Page, segments: readonly string[]) {
    const own = segments.join('|')
    const startsHere = bookUrl(`(lists|(${own})(/[^/]*)?)/?$`)
    const path = new URL(page.url()).pathname
    const onLanding = new RegExp(`/a/books(/${BOOK_SLUG})?(/dashboard)?/?$`).test(path)
    if (onLanding) {
        const dashboard = shownTestId(page, 'dashboard-screen').filter({ visible: true })
        const hubCard = shownTestId(page, 'books-list-card-accounts').filter({ visible: true })
        await expect(dashboard.or(hubCard).first()).toBeVisible()
        await showListsHub(page)
        return
    }
    if (startsHere.test(path)) return
    await pressBooksNav(page, 'lists')
    await expect(
        shownTestId(page, 'books-list-card-accounts').filter({ visible: true })
    ).toBeVisible()
}

// Makes an account inactive from another tab, so a form open on `page` keeps the account
// it already chose. The server then refuses a post that uses it: "Line n: account <name>
// is inactive." The account picker never offers an inactive account, so this is the one
// way a person reaches that rule.
export async function makeAccountInactiveElsewhere(page: Page, accountName: string) {
    const other = await openOtherBooksPage(page)
    await openChart(other)
    await makeAccountInactive(other, accountName)
    await other.close()
}

// Puts a customer or vendor on a line of a draft journal entry, from another tab. The
// server refuses to delete a customer or vendor that a journal line names. `release`
// deletes that draft, so the delete is allowed again.
export async function nameOnDraftLine(page: Page, partyName: string) {
    const other = await openOtherBooksPage(page, ['entries'])
    await openNewEntry(other)
    await other.getByTestId('entry-memo').fill(`Names ${partyName}`)
    await fillLine(other, 0, {
        account: ACCOUNT_LABELS.checking,
        debit: '1.00',
        name: partyName,
    })
    await fillLine(other, 1, { account: ACCOUNT_LABELS.equity, credit: '1.00' })
    await other.getByTestId('entry-save-draft').click()
    await expect(other.getByTestId('entry-title')).toHaveText('Journal entry')
    await expect(other.getByTestId('entry-badge')).toHaveText('Draft')
    return {
        release: async () => {
            await other.getByTestId('entry-header-more').click()
            await other.getByRole('menuitem', { name: 'Delete draft', exact: true }).click()
            await other.getByTestId('delete-draft-confirm').click()
            await expect(other.getByTestId('entries-screen')).toBeVisible()
            await other.close()
        },
    }
}

export type HeldRequests = {
    // Resolves once the first matching request is held.
    firstHeld: Promise<void>
    // Matching requests that reached the route, held or released.
    count(): number
    release(): void
}

// Holds every request that matches `matches` until `release()`, then lets it through
// to the real server. Used to look at the screen while a write is still in flight.
export async function holdRequests(
    page: Page,
    url: string,
    matches: (request: Request) => boolean
): Promise<HeldRequests> {
    let release = () => {}
    const gate = new Promise<void>(resolve => {
        release = resolve
    })
    let arrived = () => {}
    const firstHeld = new Promise<void>(resolve => {
        arrived = resolve
    })
    let count = 0
    await page.route(url, async route => {
        if (!matches(route.request())) return route.continue()
        count += 1
        arrived()
        await gate
        return route.continue()
    })
    return { firstHeld, count: () => count, release }
}

// A save of a draft, a post of a saved draft and a delete of a draft are each one batch
// request: the line writes and the entry write, all saved or none. Only the post of a new
// entry is a separate request, a PATCH of the entry record.
export const BATCH_WRITE = '**/api/batch'

export type BatchOperation = { method: string; url: string; body?: Record<string, unknown> }

// The operations of a batch request, in the order the server runs them; none for any
// other request.
export function batchOperations(request: Request): BatchOperation[] {
    if (request.method() !== 'POST' || !new URL(request.url()).pathname.endsWith('/api/batch')) {
        return []
    }
    const body: { requests?: BatchOperation[] } | null = request.postDataJSON()
    return body?.requests ?? []
}

export type EntryWrite = 'save' | 'post' | 'delete'

function isEntryWrite(operation: BatchOperation, kind: EntryWrite) {
    if (!operation.url.includes('/books_journal_entries/')) return false
    if (kind === 'delete') return operation.method === 'DELETE'
    if (operation.method === 'DELETE') return false
    const posts = operation.body?.status === 'posted'
    return kind === 'post' ? posts : !posts
}

// The place of the entry write in a batch of this kind: a draft save (the entry insert or
// its update, with no post), a post of a saved draft, or a draft delete. -1 for a request
// that is not such a batch.
export function entryWriteIndex(request: Request, kind: EntryWrite): number {
    return batchOperations(request).findIndex(operation => isEntryWrite(operation, kind))
}

export function isBatchOf(kind: EntryWrite) {
    return (request: Request) => entryWriteIndex(request, kind) >= 0
}

// Answers a batch as PocketBase does when its operation `index` is refused: a 400 whose
// body carries that operation's own error body. Nothing of the batch is saved.
export function refuseBatchOperation(route: Route, index: number, response: object) {
    return route.fulfill({
        status: 400,
        contentType: 'application/json',
        body: JSON.stringify({
            status: 400,
            message: 'Batch transaction failed.',
            data: {
                requests: {
                    [index]: {
                        code: 'batch_request_failed',
                        message: 'Batch request failed.',
                        response,
                    },
                },
            },
        }),
    })
}

// Refuses the entry write of every batch of this kind with a message-only 400; every
// other request passes.
export async function refuseEntryWrite(page: Page, kind: EntryWrite, message: string) {
    await page.route(BATCH_WRITE, route => {
        const index = entryWriteIndex(route.request(), kind)
        if (index < 0) return route.continue()
        return refuseBatchOperation(route, index, { status: 400, message, data: {} })
    })
}

// Two frames let a navigation queued in a request continuation run before a negative check.
export function settleFrames(page: Page) {
    return page.evaluate(
        () =>
            new Promise<void>(resolve =>
                requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
            )
    )
}
