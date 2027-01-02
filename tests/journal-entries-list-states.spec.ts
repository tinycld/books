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

test('the search finds a part of a memo, with % and _ as they are, and a short number', async ({
    page,
}) => {
    const stamp = uniqueName('Literal')
    await openJournal(page)
    await makeDraft(page, `${stamp} 50% a_b`)
    const number = await makePosted(page, `${stamp} 500 axb`)

    // A part of a word, from its middle
    await search(page, stamp.slice(2))
    await expect(listItems(page, stamp)).toHaveCount(2)
    await search(page, '50%')
    await expect(listItems(page, `${stamp} 50% a_b`)).toHaveCount(1)
    await expect(listItems(page, `${stamp} 500 axb`)).toHaveCount(0)
    await search(page, 'a_b')
    await expect(listItems(page, `${stamp} 50% a_b`)).toHaveCount(1)
    await expect(listItems(page, `${stamp} 500 axb`)).toHaveCount(0)

    // One or two characters name an entry by its number
    expect(number.length).toBeLessThan(3)
    await search(page, number)
    await expect(listItems(page, `${stamp} 500 axb`)).toHaveCount(1)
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

test('an empty list response shows the none state with a New button', async ({ page }) => {
    // The first seeded book has no entry, and no test of the journal makes one there
    await openBooks(page)
    await showList(page)
    const empty = shown(page, 'entries-empty')
    await expect(empty).toContainText('No journal entries yet')
    await expect(empty.getByTestId('entries-new')).toBeVisible()
    await expect(shown(page, 'entries-no-match')).toHaveCount(0)
})
