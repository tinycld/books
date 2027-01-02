// The Reverse item of a row on a later page: the menu reads the reversals of its entry when it opens, and does not
// offer Reverse before the answer. A reversed entry never offers it
import { expect, test } from '@tinycld/core/e2e-helpers'
import { shown } from './helpers/book'
import {
    backToList,
    chooseRange,
    fillEntry,
    findItem,
    openJournal,
    postEntry,
    search,
    showList,
    uniqueName,
} from './helpers/journal'
import { manyDrafts, writtenLines } from './helpers/many'
import { holdSubs } from './helpers/socket'

type Page = Parameters<typeof openJournal>[0]

// More than one page of the list, all of them newer than the two entries of the test
const NEWER = 130

/** Posted on the last day of the year before, so each draft of `manyDrafts` is above it in the list. */
async function postedLastYear(page: Page, memo: string) {
    await fillEntry(page, memo)
    await shown(page, 'entry-date').fill(`${new Date().getUTCFullYear() - 1}-12-31`)
    await postEntry(page)
    await backToList(page)
}

async function openMenu(page: Page, id: string) {
    await shown(page, `entries-row-menu-${id}`).click()
    await expect(page.getByTestId('entries-menu-open')).toBeVisible()
}

async function closeMenu(page: Page) {
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('entries-menu-open')).toHaveCount(0)
}

async function scrollToRow(page: Page, id: string) {
    await page.getByTestId('entries-list').filter({ visible: true }).hover()
    await expect(async () => {
        await page.mouse.wheel(0, 4000)
        await expect(shown(page, `entries-row-menu-${id}`)).toBeVisible({ timeout: 250 })
    }).toPass()
}

test('a row on a later page offers Reverse only after its reversals are read, and never when it has one', async ({
    page,
    server,
}) => {
    let isHolding = false
    const reversals = await holdSubs(
        page,
        frame => isHolding && JSON.stringify([frame.where, frame.keys]).includes('"reverses"')
    )
    const lines = writtenLines(page)
    const stamp = uniqueName('Later')
    await openJournal(page)
    await postedLastYear(page, `${stamp} reversed`)
    await postedLastYear(page, `${stamp} open`)
    await chooseRange(page, 'All dates')
    const reversed = await findItem(page, `${stamp} reversed`)
    await openMenu(page, reversed)
    await page.getByTestId('entries-menu-reverse').click()
    await page.getByTestId('reverse-confirm').click()
    await expect(shown(page, 'entry-read-only')).toBeVisible()
    await backToList(page)
    const plain = await findItem(page, `${stamp} open`)
    await manyDrafts(server, lines[0]?.book ?? '', stamp, NEWER)

    // full load: the store forgets the reversals that it read for the rows above
    await page.reload()
    await search(page, '')
    await showList(page)
    await chooseRange(page, 'All dates')
    isHolding = true

    await scrollToRow(page, plain)
    await openMenu(page, plain)
    await expect.poll(reversals.held).toBeGreaterThan(0)
    await expect(page.getByTestId('entries-menu-void')).toBeVisible()
    await expect(page.getByTestId('entries-menu-reverse')).toHaveCount(0)
    reversals.release()
    await expect(page.getByTestId('entries-menu-reverse')).toBeVisible()
    await closeMenu(page)

    // Its reversal is on the first page: the menu never offers it
    await scrollToRow(page, reversed)
    await openMenu(page, reversed)
    await expect(page.getByTestId('entries-menu-void')).toBeVisible()
    await expect(page.getByTestId('entries-menu-reverse')).toHaveCount(0)
})
