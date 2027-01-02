// The page of a posted entry: what it shows, the way back and an entry that does not exist
import { expect, type login, PHONE, test } from '@tinycld/core/e2e-helpers'
import { shown } from './helpers/book'
import { accountRow, rowAction, showChart } from './helpers/chart'
import {
    ACCOUNTS,
    backToList,
    fillEntry,
    findItem,
    listItems,
    makeDraft,
    makePosted,
    openJournal,
    postEntry,
    uniqueName,
} from './helpers/journal'

type Page = Parameters<typeof login>[0]

interface Seen {
    notFound: boolean
    zeroTotal: boolean
    bodyWithoutLines: boolean
    blankAccount: boolean
}

/** Records each state that the page must never show while it opens an entry. */
async function watchOpening(page: Page) {
    await page.evaluate(() => {
        const seen = {
            notFound: false,
            zeroTotal: false,
            bodyWithoutLines: false,
            blankAccount: false,
        }
        const all = (id: string) => [...document.querySelectorAll(`[data-testid="${id}"]`)]
        new MutationObserver(() => {
            if (all('entry-not-found').length) seen.notFound = true
            if (all('entry-big-total').some(node => node.textContent?.trim() === '$0.00')) {
                seen.zeroTotal = true
            }
            if (all('entry-read-only').length && !all('entry-line-0').length) {
                seen.bodyWithoutLines = true
            }
            const accounts = document.querySelectorAll(
                '[data-testid="entry-read-only"] [data-testid^="entry-line-account-"]'
            )
            if ([...accounts].some(node => !node.textContent?.trim())) seen.blankAccount = true
        }).observe(document.body, { subtree: true, childList: true, characterData: true })
        Object.assign(window, { seenWhileOpening: seen })
    })
    return () =>
        page.evaluate(() => (window as unknown as { seenWhileOpening: Seen }).seenWhileOpening)
}

for (const [sizeName, viewport] of [
    ['desktop', undefined],
    ['phone', PHONE],
] as const) {
    test(`posted entry: header, details, lines and balanced totals (${sizeName})`, async ({
        page,
    }) => {
        const memo = uniqueName('Read view')
        await openJournal(page)
        const number = await makePosted(page, memo)
        await findItem(page, memo)
        if (viewport) await page.setViewportSize(viewport)
        const seen = await watchOpening(page)
        await listItems(page, memo).click()

        const view = shown(page, 'entry-read-only')
        await expect(shown(page, 'entry-title')).toContainText(number)
        await expect(shown(page, 'entry-badge')).toHaveText('Posted')
        await expect(shown(page, 'entry-big-total')).toHaveText('$10.00')
        await expect(view).toContainText(memo)
        await expect(shown(page, 'entry-detail-posted-by')).toContainText(
            /Posted by\s.+, [A-Z][a-z]{2} \d{1,2}, \d{4}, \d{1,2}:\d{2}/
        )
        await expect(page.getByTestId(/^entry-line-\d+$/).filter({ visible: true })).toHaveCount(2)
        await expect(shown(page, 'entry-line-account-0')).toHaveText(ACCOUNTS.checking)
        await expect(shown(page, 'entry-line-account-1')).toHaveText(ACCOUNTS.equity)
        await expect(shown(page, 'entry-line-debit-0')).toHaveText('$10.00')
        await expect(shown(page, 'entry-line-credit-1')).toHaveText('$10.00')
        await expect(shown(page, 'entry-total-debits')).toHaveText('$10.00')
        await expect(shown(page, 'entry-total-credits')).toHaveText('$10.00')
        expect(await seen()).toEqual({
            notFound: false,
            zeroTotal: false,
            bodyWithoutLines: false,
            blankAccount: false,
        })
    })

    test(`register: the drawer links to the entry (${sizeName})`, async ({ page }) => {
        const memo = uniqueName('From register')
        await openJournal(page)
        await makePosted(page, memo)
        await shown(page, 'books-nav-accounts').click()
        await showChart(page)
        await expect(accountRow(page, 'Business Checking')).toBeVisible()
        await rowAction(page, 'Business Checking', 'View register')
        await expect(shown(page, 'register-title')).toContainText('Business Checking')
        if (viewport) await page.setViewportSize(viewport)

        const prefix = viewport ? /^register-card-/ : /^register-row-/
        await page.getByTestId(prefix).filter({ visible: true, hasText: memo }).click()
        await page.getByTestId('register-open-entry').click()
        await expect(shown(page, 'entry-read-only')).toContainText(memo)
        await expect(shown(page, 'entry-back')).toContainText('Register')
        await shown(page, 'entry-back').click()
        await expect(shown(page, 'register-title')).toBeVisible()
        await expect(page.getByTestId('entry-read-only').filter({ visible: true })).toHaveCount(0)
    })
}

test('opening a reversed entry: the reversed-by link is never missing early', async ({ page }) => {
    const memo = uniqueName('Reversed link')
    await openJournal(page)
    await makePosted(page, memo)
    await findItem(page, memo)
    await listItems(page, memo).click()
    await shown(page, 'entry-reverse').click()
    await page.getByTestId('reverse-confirm').click()
    await expect(shown(page, 'entry-link-reverses')).toBeVisible()
    await shown(page, 'entry-back').click()
    await findItem(page, memo)
    await page.evaluate(() => {
        const seen = { bodyWithoutLink: false }
        new MutationObserver(() => {
            const has = (id: string) => !!document.querySelector(`[data-testid="${id}"]`)
            if (has('entry-read-only') && !has('entry-link-reversed-by')) {
                seen.bodyWithoutLink = true
            }
        }).observe(document.body, { subtree: true, childList: true })
        Object.assign(window, { seenWhileOpening: seen })
    })
    await listItems(page, memo).click()
    await expect(shown(page, 'entry-link-reversed-by')).toBeVisible()
    const seen = await page.evaluate(
        () =>
            (window as unknown as { seenWhileOpening: { bodyWithoutLink: boolean } })
                .seenWhileOpening
    )
    expect(seen).toEqual({ bodyWithoutLink: false })
})

test('opening an auto-reverse entry: the date reads "Will reverse on <date>"', async ({ page }) => {
    const memo = uniqueName('Auto reverse')
    const inTwoDays = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
    await openJournal(page)
    await fillEntry(page, memo)
    await shown(page, 'entry-auto-reverse').fill(inTwoDays)
    await postEntry(page)
    await expect(shown(page, 'entry-auto-reverse')).toHaveText(
        /^Will reverse on [A-Z][a-z]{2} \d{1,2}, \d{4}$/
    )
})

test('back: returns to the list, and the browser back does not bring the entry again', async ({
    page,
}) => {
    const memo = uniqueName('Back')
    await openJournal(page)
    await makePosted(page, memo)
    await findItem(page, memo)
    await listItems(page, memo).click()
    await expect(shown(page, 'entry-read-only')).toBeVisible()
    await backToList(page)
    await page.goBack()
    await expect(page.getByTestId('entry-read-only').filter({ visible: true })).toHaveCount(0)
})

test('void details: voided by carries a date-time', async ({ page }) => {
    const memo = uniqueName('Voided by')
    await openJournal(page)
    await makePosted(page, memo)
    await findItem(page, memo)
    await listItems(page, memo).click()
    await shown(page, 'entry-void').click()
    await page.getByTestId('void-confirm').click()
    await expect(shown(page, 'entry-detail-voided-by')).toContainText(/Voided by\s.+\d{1,2}:\d{2}/)
})

test('not found: an unknown id shows the message and a way back', async ({ page }) => {
    await openJournal(page)
    await page.evaluate(() => {
        const url = `${window.location.pathname}/doesnotexist0000`
        window.history.pushState({}, '', url)
        window.dispatchEvent(new PopStateEvent('popstate'))
    })
    await expect(shown(page, 'entry-not-found')).toContainText('This entry does not exist')
    await page.goBack()
    await expect(shown(page, 'entries-screen')).toBeVisible()
})

test('a draft shows the form, never the read-only view first', async ({ page }) => {
    const memo = uniqueName('Draft opens')
    await openJournal(page)
    await makeDraft(page, memo)
    await findItem(page, memo)
    await page.evaluate(() => {
        const seen = { readOnly: false }
        new MutationObserver(() => {
            if (document.querySelector('[data-testid="entry-read-only"]')) seen.readOnly = true
        }).observe(document.body, { subtree: true, childList: true })
        Object.assign(window, { seenWhileOpening: seen })
    })
    await listItems(page, memo).click()
    await expect(shown(page, 'entry-memo')).toHaveValue(memo)
    await expect(shown(page, 'entry-line-debit-0')).toBeEditable()
    const seen = await page.evaluate(
        () => (window as unknown as { seenWhileOpening: { readOnly: boolean } }).seenWhileOpening
    )
    expect(seen).toEqual({ readOnly: false })
})
