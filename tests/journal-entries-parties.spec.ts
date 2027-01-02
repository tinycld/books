// A line of the journal can name a customer or a vendor. The form does not show it yet, and must not lose it
import { expect, type login, newUserId, test } from '@tinycld/core/e2e-helpers'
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
    // raw write: no screen sets the customer of a line yet
    await server.records.create('books/customers', {
        id: customer,
        book: String(line?.book),
        display_name: memo,
    })
    await server.records.update('books/journal_lines', first, { customer })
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
