// The list of the journal reads its entries page by page. No screen makes many entries fast, so a client in Node
// writes them as the owner
import { randomUUID } from 'node:crypto'
import { expect, newUserId, ownerOf, type TestServer, test } from '@tinycld/core/e2e-helpers'
import { listItems, openJournal, showList, uniqueName } from './helpers/journal'

// More than one page of the list
const ENTRIES = 130

/** Drafts with no lines, on the first day of the year, in the book of the shown list. */
async function draftsElsewhere(server: TestServer, book: string, stamp: string) {
    const auth = await ownerOf(server)
    const date = `${new Date().getUTCFullYear()}-01-01`
    // Entries of one day are in the order of their ids, the largest first. So the entry 000 is the last one
    const ids = Array.from({ length: ENTRIES }, () => newUserId()).sort()
    const ops = ids.map((id, index) => ({
        op: 'insert',
        collection: 'books/journal_entries',
        row: {
            id,
            book,
            date,
            doc_type: 'journal',
            origin: 'manual',
            memo: `${stamp} ${String(index).padStart(3, '0')}`,
        },
    }))
    // raw write: a setup of many rows, which is not what the test covers
    const response = await auth.fetch('/api/ferrobase/v1/records/write', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': randomUUID() },
        body: JSON.stringify({ ops }),
    })
    expect(response.status, await response.text()).toBe(200)
}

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
    await draftsElsewhere(server, bookOfList(frames), stamp)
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
