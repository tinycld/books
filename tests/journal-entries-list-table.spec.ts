// The rows and the cards of the list of the journal, their order and what opens an entry
import { expect, PHONE, test } from '@tinycld/core/e2e-helpers'
import { shown } from './helpers/book'
import {
    backToList,
    findItem,
    listItems,
    makeDraft,
    makePosted,
    openJournal,
    search,
    uniqueName,
} from './helpers/journal'
import { JOURNAL, layoutFaults } from './helpers/layout'

for (const [sizeName, viewport] of [
    ['desktop', undefined],
    ['phone', PHONE],
] as const) {
    test(`labels: draft, posted, void and reversal rows show their number, type and status (${sizeName})`, async ({
        page,
    }) => {
        const stamp = uniqueName('Labels')
        await openJournal(page)
        await makeDraft(page, `${stamp} draft`)
        const number = await makePosted(page, `${stamp} posted`)
        if (viewport) await page.setViewportSize(viewport)

        const draft = listItems(page, `${stamp} draft`)
        const posted = listItems(page, `${stamp} posted`)
        const draftId = await findItem(page, `${stamp} draft`)
        await expect(shown(page, `entries-status-${draftId}`)).toHaveText('Draft')
        await expect(draft).toContainText('$10.00')

        const postedId = await findItem(page, `${stamp} posted`)
        await expect(shown(page, `entries-status-${postedId}`)).toHaveText('Posted')
        await expect(posted).toContainText(number)
        await expect(posted).toContainText('Journal entry')

        // Void, from the menu of the row. Its reversal names it
        await shown(page, `entries-row-menu-${postedId}`).click()
        await page.getByRole('menuitem', { name: 'Void', exact: true }).click()
        await shown(page, 'void-confirm').click()
        await expect(shown(page, `entries-status-${postedId}`)).toHaveText('Void')
        await search(page, 'Void of')
        await expect(listItems(page, `Reverses ${number}`)).toContainText('Void reversal')
    })
}

test('order: entry dates never increase down the list', async ({ page }) => {
    const stamp = uniqueName('Order')
    await openJournal(page)
    await makeDraft(page, `${stamp} one`)
    await makeDraft(page, `${stamp} two`)
    await search(page, stamp)
    await expect(listItems(page, stamp)).toHaveCount(2)
    const days = await page
        .getByTestId(/^entries-cell-date-/)
        .filter({ visible: true })
        .evaluateAll(cells =>
            cells
                .map(cell => ({ y: cell.getBoundingClientRect().y, day: cell.textContent ?? '' }))
                .sort((a, b) => a.y - b.y)
                .map(cell => Date.parse(cell.day))
        )
    expect(days.length).toBeGreaterThan(1)
    expect(days).toEqual([...days].sort((a, b) => b - a))
})

test('press: Enter and Space on a focused row open entries/[id]', async ({ page }) => {
    const memo = uniqueName('Keys row')
    await openJournal(page)
    await makeDraft(page, memo)
    await findItem(page, memo)

    for (const key of ['Enter', 'Space']) {
        await listItems(page, memo).focus()
        await page.keyboard.press(key)
        await expect(shown(page, 'entry-memo')).toHaveValue(memo)
        await backToList(page)
    }
})

test('search: the lower-case number shows that row and hides the draft row', async ({ page }) => {
    const stamp = uniqueName('By number')
    await openJournal(page)
    await makeDraft(page, `${stamp} draft`)
    const number = await makePosted(page, `${stamp} posted`)
    await search(page, number)
    await expect(listItems(page, `${stamp} posted`)).toHaveCount(1)
    await expect(listItems(page, `${stamp} draft`)).toHaveCount(0)
})

test('a new entry dated today is among the first rows without searching', async ({ page }) => {
    const memo = uniqueName('Default list')
    await openJournal(page)
    await makeDraft(page, memo)
    await expect(listItems(page, memo)).toHaveCount(1)
})

test('no cell overlaps the next one and the total is inside, at each width', async ({ page }) => {
    const memo = uniqueName('A memo that is much longer than the column of the memo has room for')
    await openJournal(page)
    await makeDraft(page, memo, '123456.78')
    for (const width of [1440, 1024, 900, 390]) {
        await page.setViewportSize({ width, height: 900 })
        await expect.poll(() => layoutFaults(page, undefined, JOURNAL), `at ${width}`).toEqual([])
    }
    await page.setViewportSize({ width: 1440, height: 900 })
    await expect(shown(page, 'entries-table')).toBeVisible()
    await expect.poll(() => layoutFaults(page, undefined, JOURNAL)).toEqual([])
    // The first frame after a change of the width, before the app has measured it
    expect(await layoutFaults(page, 700, JOURNAL), 'first frame at 700').toEqual([])
})
