// An automatic reversal that did not post: the page of the entry says it, and the list marks the entry.
// The server posts a due reversal at the top of the hour, so the entry here reverses in 2 days, and the clock of the
// page is set 4 days ahead. A reversal that the server refused is not covered
import { expect, PHONE, test } from '@tinycld/core/e2e-helpers'
import { shown } from './helpers/book'
import {
    fillEntry,
    findItem,
    listItems,
    openJournal,
    postEntry,
    uniqueName,
} from './helpers/journal'

const DAY_MS = 24 * 60 * 60 * 1000

for (const [sizeName, viewport] of [
    ['desktop', undefined],
    ['phone', PHONE],
] as const) {
    test(`an overdue automatic reversal is named in the entry and marked in the list (${sizeName})`, async ({
        page,
    }) => {
        const memo = uniqueName('Overdue accrual')
        const start = Date.now()
        // Two days ahead in UTC is after the entry date in each time zone
        const reverseOn = new Date(start + 2 * DAY_MS).toISOString().slice(0, 10)
        await openJournal(page)
        if (viewport) await page.setViewportSize(viewport)
        await fillEntry(page, memo)
        await shown(page, 'entry-auto-reverse').fill(reverseOn)
        await postEntry(page)
        await expect(shown(page, 'entry-auto-reverse')).toHaveText(/^Will reverse on /)

        await page.clock.setFixedTime(new Date(start + 4 * DAY_MS))
        await shown(page, 'entry-back').click()
        const id = await findItem(page, memo)
        await expect(shown(page, `entries-overdue-${id}`)).toHaveText('Reversal overdue')

        await listItems(page, memo).click()
        await expect(shown(page, 'entry-auto-reverse')).toHaveText(
            /^The automatic reversal of .+ did not post\. Reverse or void this entry\.$/
        )
    })
}
