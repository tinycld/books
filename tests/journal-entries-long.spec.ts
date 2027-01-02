// An entry of 1,000 lines. Only the lines near the screen are mounted, so the walk of the focus and the jump to an
// error must bring a line first
import { expect, test } from '@tinycld/core/e2e-helpers'
import { shown } from './helpers/book'
import {
    backToList,
    fillEntry,
    findItem,
    listItems,
    openJournal,
    uniqueName,
} from './helpers/journal'
import { longDraft, writtenLines } from './helpers/many'

const LINES = 1000

test('the walk of the focus, a new line, the jump to an error and the save of 1,000 lines', async ({
    page,
    server,
}) => {
    const seeds = writtenLines(page)
    await openJournal(page)
    await fillEntry(page, uniqueName('Seed'))
    await shown(page, 'entry-save-draft').click()
    await expect(shown(page, 'entry-more')).toBeVisible()
    await backToList(page)
    const memo = uniqueName('Thousand')
    const ids = await longDraft(server, seeds, memo, LINES)
    await findItem(page, memo)
    await listItems(page, memo).click()
    const line = (cell: string, index: number) => shown(page, `entry-line-${cell}-${index}`)

    await expect(shown(page, 'entry-total-debits')).toHaveText(/6,170\.00/)
    await expect(line('memo', 0)).toHaveValue('line 1')
    await expect(page.getByRole('group', { name: 'Line 1 of 1000', exact: true })).toBeVisible()
    await expect(line('memo', LINES - 1)).toHaveCount(0)

    // Enter goes from cell to cell, past the lines of the first draw
    await line('memo', 0).click()
    for (let index = 1; index <= 30; index += 1) {
        await page.keyboard.press('Enter')
        await expect(line('account', index)).toBeFocused()
        // Enter opens the picker of an account, so Tab leaves it
        await page.keyboard.press('Tab')
        await expect(line('debit', index)).toBeFocused()
        for (const cell of ['credit', 'memo']) {
            await page.keyboard.press('Enter')
            await expect(line(cell, index)).toBeFocused()
        }
    }
    // Tab too: the account, the amounts, the memo and the menu of each line
    for (let press = 0; press < 5 * 20; press += 1) await page.keyboard.press('Tab')
    await expect(line('memo', 50)).toBeFocused()

    // A new line at the end was never drawn: the list goes there, and the line gets the focus
    await page.keyboard.press('Alt+Enter')
    await expect(line('account', LINES)).toBeFocused()
    await line('debit', LINES).fill('12.x')
    // Away from it, so that it is not mounted any more
    await shown(page, 'entry-memo').focus()
    await shown(page, 'entry-memo').scrollIntoViewIfNeeded()
    await line('memo', 0).click()
    await expect(line('debit', LINES)).toHaveCount(0)

    await shown(page, 'entry-save-draft').click()
    await expect(line('account', LINES)).toBeFocused()
    await expect(shown(page, `entry-line-error-${LINES}`)).toContainText('Choose an account')

    // With no text the line is blank: the entry saves as it is then
    await line('debit', LINES).fill('')
    await expect(shown(page, 'entry-balance-status')).toHaveText('In balance')
    await line('memo', LINES - 1).fill('the last line, changed')
    await shown(page, 'entry-save-draft').click()
    await expect(shown(page, 'entry-save-draft')).toBeEnabled()
    await expect(shown(page, `entry-line-error-${LINES}`)).toHaveCount(0)
    await expect
        .poll(async () => (await server.records.get('books/journal_lines', ids.at(-1) ?? ''))?.memo)
        .toBe('the last line, changed')
    await backToList(page)
    await findItem(page, memo)
    await listItems(page, memo).click()
    await line('memo', 0).click()
    await page.keyboard.press('Alt+Enter')
    await expect(line('memo', LINES - 1)).toHaveValue('the last line, changed')
})
