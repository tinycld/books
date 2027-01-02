// The list of the journal reads its entries page by page
import { expect, test } from '@tinycld/core/e2e-helpers'
import { listItems, openJournal, showList, uniqueName } from './helpers/journal'
import { manyDrafts } from './helpers/many'

// More than one page of the list
const ENTRIES = 130

/** The book of the list on screen, from the subscription of its entries. */
function bookOfList(frames: string[]) {
    for (const frame of frames) {
        const match = /"books\/journal_entries".*?"book":\{"_eq":"([A-Z0-9]+)"\}/.exec(frame)
        if (match?.[1]) return match[1]
    }
    return ''
}

test('the list reads more entries as the person scrolls to its end', async ({ page, server }) => {
    const stamp = uniqueName('Paged')
    const frames: string[] = []
    page.on('websocket', socket => {
        socket.on('framesent', ({ payload }) => frames.push(String(payload)))
    })
    await openJournal(page)
    await expect.poll(() => bookOfList(frames)).not.toBe('')
    await manyDrafts(server, bookOfList(frames), stamp, ENTRIES)
    await showList(page)
    const newest = listItems(page, `${stamp} ${ENTRIES - 1}`)
    const oldest = listItems(page, `${stamp} 000`)
    await expect(oldest).toHaveCount(0)
    await page.getByTestId('entries-list').filter({ visible: true }).hover()
    await expect(async () => {
        await page.mouse.wheel(0, 4000)
        await expect(oldest).toHaveCount(1, { timeout: 250 })
    }).toPass()
    await expect(newest).toHaveCount(0)
})
