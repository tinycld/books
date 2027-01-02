// Leaving an entry while its save is held, and Books opened again
import { expect, holdWrites, test } from '@tinycld/core/e2e-helpers'
import { shown } from './helpers/book'
import {
    findItem,
    listItems,
    makeDraft,
    openJournal,
    openSecondJournal,
    uniqueName,
} from './helpers/journal'

test('back with no edits since Save draft leaves without the discard dialog', async ({ page }) => {
    const memo = uniqueName('Held save leave')
    const writes = await holdWrites(page)
    await openJournal(page)
    await makeDraft(page, memo)
    await findItem(page, memo)
    await listItems(page, memo).click()
    writes.start()
    await shown(page, 'entry-memo').fill(`${memo} edited`)
    await shown(page, 'entry-save-draft').click()
    await writes.arrived()
    await shown(page, 'entry-back').click()
    await expect(shown(page, 'entries-screen')).toBeVisible()
    await expect(page.getByTestId('discard-dialog')).toHaveCount(0)
    await writes.accept()
})

test('a fresh page reopened at an entry reaches exactly one list', async ({ page, context }) => {
    const memo = uniqueName('Reopened')
    await openJournal(page)
    await makeDraft(page, memo)
    await findItem(page, memo)
    await listItems(page, memo).click()
    await expect(shown(page, 'entry-screen')).toBeVisible()

    const fresh = await context.newPage()
    await openSecondJournal(fresh)
    await expect(fresh.getByTestId('entries-screen').filter({ visible: true })).toHaveCount(1)
    await fresh.close()
})
