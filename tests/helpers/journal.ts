// What the specs of the journal share. They work in the second seeded book, which has accounts and posted entries.
// The tests of a worker share its database, so each entry that a test makes has a memo of its own
import {
    appShell,
    expect,
    type login,
    navigateToPackage,
    SETTINGS_PATH,
} from '@tinycld/core/e2e-helpers'
import { openBooks, SECOND_BOOK, shown, switchToBook } from './book'
import { uniqueName } from './chart'

type Page = Parameters<typeof login>[0]

export { uniqueName }

export const ACCOUNTS = {
    checking: '1000 Business Checking',
    equity: "3000 Owner's Equity",
    rent: '6100 Rent',
} as const

export async function openJournal(page: Page) {
    await openBooks(page)
    await switchToBook(page, SECOND_BOOK.slug)
    await showList(page)
}

export async function showList(page: Page) {
    await shown(page, 'books-nav-entries').click()
    await expect(shown(page, 'entries-screen')).toBeVisible()
}

export async function openNewEntry(page: Page) {
    await shown(page, 'entries-new').first().click()
    await expect(shown(page, 'entry-screen')).toBeVisible()
    await expect(shown(page, 'entry-line-account-0')).toBeVisible()
}

interface Line {
    account?: string
    debit?: string
    credit?: string
    memo?: string
}

export async function chooseAccount(page: Page, index: number, account: string) {
    await shown(page, `entry-line-account-${index}`).click()
    await page.getByRole('menuitem', { name: account }).click()
    await expect(shown(page, `entry-line-account-${index}`)).toContainText(account)
}

export async function fillLine(page: Page, index: number, line: Line) {
    if (line.account) await chooseAccount(page, index, line.account)
    if (line.debit) await shown(page, `entry-line-debit-${index}`).fill(line.debit)
    if (line.credit) await shown(page, `entry-line-credit-${index}`).fill(line.credit)
    if (line.memo) await shown(page, `entry-line-memo-${index}`).fill(line.memo)
}

/** A new form with a memo and two lines that balance. */
export async function fillEntry(page: Page, memo: string, amount = '10.00') {
    await openNewEntry(page)
    await shown(page, 'entry-memo').fill(memo)
    await fillLine(page, 0, { account: ACCOUNTS.checking, debit: amount })
    await fillLine(page, 1, { account: ACCOUNTS.equity, credit: amount })
    await expect(shown(page, 'entry-balance-status')).toHaveText('In balance')
}

export async function saveDraft(page: Page) {
    await shown(page, 'entry-save-draft').click()
    // A new draft gets its own address and its delete
    await expect(shown(page, 'entry-more')).toBeVisible()
}

export async function postEntry(page: Page) {
    await shown(page, 'entry-post').click()
    await expect(shown(page, 'entry-read-only')).toBeVisible()
}

export const listItems = (page: Page, memo: string) =>
    page.getByTestId(/^entries-(row|card)-(?!menu-)/).filter({ hasText: memo, visible: true })

export async function search(page: Page, text: string) {
    await shown(page, 'entries-search').fill(text)
}

export async function itemId(page: Page, memo: string) {
    const testId = await listItems(page, memo).getAttribute('data-testid')
    return String(testId).replace(/^entries-(row|card)-/, '')
}

export async function backToList(page: Page) {
    await shown(page, 'entry-back').click()
    await expect(shown(page, 'entries-screen')).toBeVisible()
}

/** From the list: a saved draft, and back to the list. */
export async function makeDraft(page: Page, memo: string, amount?: string) {
    await fillEntry(page, memo, amount)
    await saveDraft(page)
    await backToList(page)
}

/** From the list: a posted entry, and back to the list. Gives its number. */
export async function makePosted(page: Page, memo: string, amount?: string) {
    await fillEntry(page, memo, amount)
    await postEntry(page)
    const number = await entryNumber(page)
    await backToList(page)
    return number
}

/** The number in the title of the page of an entry. */
export async function entryNumber(page: Page) {
    await expect(shown(page, 'entry-title')).toHaveText(/Journal entry \d+/)
    const title = await shown(page, 'entry-title').innerText()
    return title.match(/\d+/)?.[0] ?? ''
}

export async function chooseRange(page: Page, label: string) {
    await shown(page, 'entries-range').click()
    await page.getByRole('menuitem', { name: label, exact: true }).click()
    await expect(shown(page, 'entries-range')).toContainText(label)
}

/** The one item of the list with this memo: a reversal of it has another one. */
export async function findItem(page: Page, memo: string) {
    await search(page, memo)
    // The rows of before the search stay for a moment, and a press there is lost
    await expect(listItems(page, '')).toHaveCount(1)
    await expect(listItems(page, memo)).toHaveCount(1)
    return itemId(page, memo)
}

/** A second page of the same person, signed in already, at the list of the second book. */
export async function openSecondJournal(page: Page) {
    // full load: a new page of the same session
    await page.goto(SETTINGS_PATH)
    await expect(appShell(page)).toBeVisible()
    await navigateToPackage(page, 'books')
    await switchToBook(page, SECOND_BOOK.slug)
    await showList(page)
}
