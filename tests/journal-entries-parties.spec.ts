// A line of the journal can name a customer or a vendor. The form does not show it yet, and must not lose it
import { randomUUID } from 'node:crypto'
import { expect, type login, newUserId, ownerOf, test } from '@tinycld/core/e2e-helpers'
import { shown } from './helpers/book'
import {
    backToList,
    findItem,
    listItems,
    makeDraft,
    openJournal,
    openSecondJournal,
    uniqueName,
} from './helpers/journal'

type Page = Parameters<typeof login>[0]

/** The ids of the lines that the page inserts, in the order of its writes. */
function insertedLines(page: Page) {
    const ids: string[] = []
    page.on('websocket', socket => {
        socket.on('framesent', ({ payload }) => {
            const frame = JSON.parse(String(payload))
            if (frame.t !== 'write') return
            for (const { op, collection, row } of frame.ops) {
                if (op === 'insert' && collection === 'books/journal_lines') ids.push(row.id)
            }
        })
    })
    return ids
}

async function openEntry(page: Page, memo: string) {
    await findItem(page, memo)
    await listItems(page, memo).click()
}

test('a save and a correction keep the customer of a line', async ({ page, server }) => {
    const memo = uniqueName('Party')
    const lines = insertedLines(page)
    await openJournal(page)
    await makeDraft(page, memo)
    const [first = ''] = lines
    const line = await server.records.get('books/journal_lines', first)
    const customer = newUserId()
    const entry = String(line?.entry)
    const stored = await server.records.get('books/journal_entries', entry)
    const auth = await ownerOf(server)
    // raw write: no screen sets the customer of a line yet. A write of a line names the revision of its entry
    const response = await auth.fetch('/api/ferrobase/v1/records/write', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': randomUUID() },
        body: JSON.stringify({
            ops: [
                {
                    op: 'insert',
                    collection: 'books/customers',
                    row: { id: customer, book: line?.book, display_name: memo },
                },
                { op: 'update', collection: 'books/journal_lines', id: first, set: { customer } },
                {
                    op: 'update',
                    collection: 'books/journal_entries',
                    id: entry,
                    set: { seen: stored?.revision },
                },
            ],
        }),
    })
    expect(response.status, await response.text()).toBe(200)
    const customerOf = async (id: string) =>
        (await server.records.get('books/journal_lines', id))?.customer

    await openSecondJournal(page)
    await openEntry(page, memo)
    await shown(page, 'entry-line-memo-0').fill('with a customer')
    await shown(page, 'entry-save-draft').click()
    await expect(shown(page, 'entry-save-draft')).toBeEnabled()
    await expect
        .poll(async () => (await server.records.get('books/journal_lines', first))?.memo)
        .toBe('with a customer')
    expect(await customerOf(first)).toBe(customer)

    await shown(page, 'entry-post').click()
    await expect(shown(page, 'entry-read-only')).toBeVisible()
    await backToList(page)
    await openEntry(page, memo)
    await shown(page, 'entry-edit').click()
    await expect(shown(page, 'entry-post')).toBeVisible()
    await expect(shown(page, 'entry-line-memo-0')).toHaveValue('with a customer')
    const before = lines.length
    await shown(page, 'entry-post').click()
    await expect(shown(page, 'entry-read-only')).toBeVisible()
    const [copy = '', other = ''] = lines.slice(before)
    expect(await customerOf(copy)).toBe(customer)
    expect(await customerOf(other)).toBeFalsy()
})
