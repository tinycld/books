// The filters of the list of the journal and its states: loading that fails, an empty book and no match
import { expect, type login, PHONE, test } from '@tinycld/core/e2e-helpers'
import { openBooks, shown } from './helpers/book'
import {
    chooseRange,
    listItems,
    makeDraft,
    makePosted,
    openJournal,
    search,
    showList,
    uniqueName,
} from './helpers/journal'
import { holdSubs } from './helpers/socket'

type Page = Parameters<typeof login>[0]

/** Refuses each load of the entries until `allow`, in place of the server. Call it before the page loads the app. */
async function refuseEntryLoads(page: Page) {
    let isRefused = true
    await page.routeWebSocket('**/ws', socket => {
        const server = socket.connectToServer()
        socket.onMessage(message => {
            const { t, id, collection } = JSON.parse(String(message))
            if (!isRefused || t !== 'sub' || collection !== 'books/journal_entries') {
                server.send(message)
                return
            }
            socket.send(JSON.stringify({ t: 'error', id, code: 'forbidden', message: 'no' }))
        })
    })
    return () => {
        isRefused = false
    }
}

test('the New button on the entries list opens the New menu with Journal entry', async ({
    page,
}) => {
    await openJournal(page)
    await page.setViewportSize(PHONE)
    await shown(page, 'entries-new').first().click()
    await expect(shown(page, 'entry-screen')).toBeVisible()
})

test('the Draft chip shows only the draft entry and All restores the rest', async ({ page }) => {
    const stamp = uniqueName('Chips')
    await openJournal(page)
    await makeDraft(page, `${stamp} draft`)
    await makePosted(page, `${stamp} posted`)
    await search(page, stamp)
    await expect(listItems(page, stamp)).toHaveCount(2)

    await shown(page, 'entries-chip-draft').click()
    await expect(listItems(page, stamp)).toHaveCount(1)
    await expect(listItems(page, `${stamp} draft`)).toHaveCount(1)

    await shown(page, 'entries-chip-all').click()
    await expect(listItems(page, stamp)).toHaveCount(2)
})

test('search narrows by memo regardless of case, no-match, and Clear filters restores', async ({
    page,
}) => {
    const memo = uniqueName('Case search')
    await openJournal(page)
    await makeDraft(page, memo)

    await search(page, memo.toLowerCase())
    await expect(listItems(page, memo)).toHaveCount(1)

    await search(page, 'zzzz-no-such')
    await expect(shown(page, 'entries-no-match')).toContainText('No entries match')
    await expect(listItems(page, memo)).toHaveCount(0)

    await shown(page, 'entries-clear-filters').click()
    await expect(shown(page, 'entries-search')).toHaveValue('')
    await expect(listItems(page, memo)).toHaveCount(1)
})

test('the search finds the starts of words and a number, and nothing for signs alone', async ({
    page,
}) => {
    const stamp = uniqueName('Starts')
    const word = stamp.split(' ')[1] ?? ''
    await openJournal(page)
    await makeDraft(page, `${stamp} rent`)
    const number = await makePosted(page, `${stamp} supplies`)

    await search(page, word.slice(0, -1))
    await expect(listItems(page, stamp)).toHaveCount(2)
    await search(page, `${word} sup`)
    await expect(listItems(page, stamp)).toHaveCount(1)
    await expect(listItems(page, `${stamp} supplies`)).toHaveCount(1)

    // The middle of a word
    await search(page, word.slice(2))
    await expect(shown(page, 'entries-no-match')).toBeVisible()

    await search(page, number)
    await expect(listItems(page, `${stamp} supplies`)).toHaveCount(1)
    await search(page, '%_')
    await expect(shown(page, 'entries-no-match')).toBeVisible()
})

test('an error shows the alert and Retry reloads the rows', async ({ page }) => {
    const allow = await refuseEntryLoads(page)
    await openJournal(page)
    const error = shown(page, 'entries-error')
    await expect(error).toContainText('Could not load journal entries')
    await expect(page.getByRole('alert')).toContainText('Could not load journal entries')

    allow()
    await shown(page, 'entries-retry').click()
    await expect(error).toHaveCount(0)
})

test('All dates keeps the seeded rows and Last fiscal year hides them', async ({ page }) => {
    const memo = uniqueName('Range')
    await openJournal(page)
    await makeDraft(page, memo)
    await expect(shown(page, 'entries-range')).toContainText('This fiscal year')
    await search(page, memo)

    await chooseRange(page, 'All dates')
    await expect(listItems(page, memo)).toHaveCount(1)

    await chooseRange(page, 'Last fiscal year')
    await expect(listItems(page, memo)).toHaveCount(0)
    await expect(shown(page, 'entries-no-match')).toContainText('No entries match')
    await expect(shown(page, 'entries-empty')).toHaveCount(0)

    await shown(page, 'entries-clear-filters').click()
    await expect(shown(page, 'entries-range')).toContainText('This fiscal year')
})

test('while a search is on its way, the list says so and its rows are no results', async ({
    page,
}) => {
    const memo = uniqueName('Pending search')
    const searches = await holdSubs(page, frame => frame.search !== undefined)
    await openJournal(page)
    await makeDraft(page, memo)
    await search(page, 'nothingfindsthis')
    await expect(shown(page, 'entries-searching')).toHaveText('Searching…')
    await expect(shown(page, 'entries-results')).toHaveAttribute('aria-busy', 'true')
    await expect(shown(page, 'entries-results')).toHaveAttribute('aria-hidden', 'true')
    await expect.poll(searches.held).toBeGreaterThan(0)
    searches.release()
    await expect(shown(page, 'entries-no-match')).toBeVisible()
    await expect(page.getByTestId('entries-searching')).toHaveCount(0)
})

test('an empty list response shows the none state with a New button', async ({ page }) => {
    // The first seeded book has no entry, and no test of the journal makes one there
    await openBooks(page)
    await showList(page)
    const empty = shown(page, 'entries-empty')
    await expect(empty).toContainText('No journal entries yet')
    await expect(empty.getByTestId('entries-new')).toBeVisible()
    await expect(shown(page, 'entries-no-match')).toHaveCount(0)
})
