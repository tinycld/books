// A write that got no answer, and the load of an entry again: the form must say what the server has, and lose nothing
import { expect, holdWrites, type login, test } from '@tinycld/core/e2e-helpers'
import { shown } from './helpers/book'
import {
    backToList,
    fillEntry,
    fillLine,
    findItem,
    listItems,
    makeDraft,
    makePosted,
    openJournal,
    openSecondJournal,
    saveDraft,
    uniqueName,
} from './helpers/journal'
import { holdSubs, refuseSubs } from './helpers/socket'

type Page = Parameters<typeof login>[0]
type Context = ReturnType<Page['context']>
type Writes = Awaited<ReturnType<typeof holdWrites>>

const CONFLICT = 'This entry changed after you opened it'
const LOAD_FAILED = 'Books could not load this entry'

async function openEntry(page: Page, memo: string) {
    await findItem(page, memo)
    await listItems(page, memo).click()
    await expect(shown(page, 'entry-screen').or(shown(page, 'entry-read-only'))).toBeVisible()
}

/** The write of this press is stored, and the page learns only that no answer came. */
async function pressAndLose(page: Page, writes: Writes, button: string) {
    writes.start()
    await shown(page, button).click()
    await writes.loseAnswer()
    writes.stop()
    await expect(shown(page, 'entry-error-summary')).toContainText('did not answer')
}

async function expectOnePosted(page: Page, memo: string) {
    await expect(shown(page, 'entry-badge')).toHaveText('Posted')
    await backToList(page)
    await findItem(page, memo)
}

async function changeElsewhere(context: Context, memo: string, typed: string) {
    const other = await context.newPage()
    await openSecondJournal(other)
    await openEntry(other, memo)
    await shown(other, 'entry-memo').fill(typed)
    await saveDraft(other)
    await expect(shown(other, 'entry-save-draft')).toBeEnabled()
    await other.close()
}

test('a lost answer of a save: the next save and the post go on', async ({ page }) => {
    const memo = uniqueName('Lost save answer')
    const writes = await holdWrites(page)
    await openJournal(page)
    await makeDraft(page, memo)
    await openEntry(page, memo)
    await shown(page, 'entry-memo').fill(`${memo} changed`)
    await pressAndLose(page, writes, 'entry-save-draft')
    await shown(page, 'entry-save-draft').click()
    await expect(shown(page, 'entry-save-draft')).toBeEnabled()
    await expect(page.getByTestId('entry-conflict')).toHaveCount(0)
    await expect(shown(page, 'entry-error-summary')).toHaveCount(0)
    await shown(page, 'entry-post').click()
    await expectOnePosted(page, `${memo} changed`)
})

test('a lost answer of a post of a new entry: the next post shows the posted entry', async ({
    page,
}) => {
    const memo = uniqueName('Lost post answer')
    const writes = await holdWrites(page, { call: 'books.postEntry' })
    await openJournal(page)
    await fillEntry(page, memo)
    writes.start()
    await shown(page, 'entry-post').click()
    await writes.accept()
    await writes.loseAnswer()
    writes.stop()
    await expect(shown(page, 'entry-error-summary')).toContainText('did not answer')
    await shown(page, 'entry-post').click()
    await expectOnePosted(page, memo)
})

test('a lost answer of the first write of a post: the next post posts that one entry', async ({
    page,
}) => {
    const memo = uniqueName('Lost first write')
    const writes = await holdWrites(page)
    await openJournal(page)
    await fillEntry(page, memo)
    await pressAndLose(page, writes, 'entry-post')
    await fillLine(page, 0, { memo: 'typed after' })
    await shown(page, 'entry-post').click()
    await expectOnePosted(page, memo)
    await listItems(page, memo).click()
    await expect(page.getByText('typed after')).toBeVisible()
})

test('a lost answer of the save of a correction: the next post replaces the entry once', async ({
    page,
}) => {
    const memo = uniqueName('Lost correction')
    const writes = await holdWrites(page)
    await openJournal(page)
    const number = await makePosted(page, memo)
    await openEntry(page, memo)
    await shown(page, 'entry-edit').click()
    await shown(page, 'entry-memo').fill(`${memo} corrected`)
    await pressAndLose(page, writes, 'entry-save-draft')
    await shown(page, 'entry-post').click()
    await expect(shown(page, 'entry-link-replaces')).toHaveText(`Replaces ${number}`)
    await expect(shown(page, 'entry-badge')).toHaveText('Posted')
})

test('another person writes between the two presses: a conflict, and nothing is overwritten', async ({
    page,
    context,
}) => {
    const memo = uniqueName('Lost then other')
    const writes = await holdWrites(page)
    await openJournal(page)
    await makeDraft(page, memo)
    await openEntry(page, memo)
    await shown(page, 'entry-memo').fill(`${memo} mine`)
    await pressAndLose(page, writes, 'entry-save-draft')
    await changeElsewhere(context, `${memo} mine`, `${memo} theirs`)
    await shown(page, 'entry-memo').fill(`${memo} mine again`)
    await shown(page, 'entry-save-draft').click()
    await expect(shown(page, 'entry-conflict')).toContainText(CONFLICT)
    await expect(shown(page, 'entry-memo')).toHaveValue(`${memo} mine again`)
    await shown(page, 'entry-conflict-load').click()
    await expect(shown(page, 'entry-memo')).toHaveValue(`${memo} theirs`)
})

test('a load that fails keeps what was typed, and a later load works', async ({
    page,
    context,
}) => {
    const memo = uniqueName('Load fails')
    let isArmed = false
    // The load asks for one entry with an order and a limit of its own
    const subs = await refuseSubs(
        page,
        frame => isArmed && frame.collection === 'books/journal_entries' && frame.limit === 1
    )
    await openJournal(page)
    await makeDraft(page, memo)
    await openEntry(page, memo)
    await changeElsewhere(context, memo, `${memo} theirs`)
    await shown(page, 'entry-memo').fill(`${memo} mine`)
    await shown(page, 'entry-save-draft').click()
    await expect(shown(page, 'entry-conflict')).toContainText(CONFLICT)
    isArmed = true
    await shown(page, 'entry-conflict-load').click()
    await expect(shown(page, 'entry-error-summary')).toContainText(LOAD_FAILED)
    await expect(shown(page, 'entry-memo')).toHaveValue(`${memo} mine`)
    await expect(shown(page, 'entry-conflict')).toBeVisible()
    expect(subs.refused()).toBeGreaterThan(0)
    subs.pass()
    await shown(page, 'entry-conflict-load').click()
    await expect(shown(page, 'entry-memo')).toHaveValue(`${memo} theirs`)
    await expect(page.getByTestId('entry-conflict')).toHaveCount(0)
})

test('a load on its way shows that it loads, and keeps what was typed until the answer', async ({
    page,
    context,
}) => {
    const memo = uniqueName('Load held')
    let isArmed = false
    const subs = await holdSubs(
        page,
        frame => isArmed && frame.collection === 'books/journal_entries' && frame.limit === 1
    )
    await openJournal(page)
    await makeDraft(page, memo)
    await openEntry(page, memo)
    await changeElsewhere(context, memo, `${memo} theirs`)
    await shown(page, 'entry-memo').fill(`${memo} mine`)
    await shown(page, 'entry-save-draft').click()
    await expect(shown(page, 'entry-conflict')).toContainText(CONFLICT)
    isArmed = true
    await shown(page, 'entry-conflict-load').click()
    await expect.poll(subs.held).toBeGreaterThan(0)
    await expect(shown(page, 'entry-conflict-load')).toHaveText('Loading…')
    await expect(shown(page, 'entry-conflict-load')).toBeDisabled()
    await expect(shown(page, 'entry-memo')).toHaveValue(`${memo} mine`)
    subs.release()
    await expect(shown(page, 'entry-memo')).toHaveValue(`${memo} theirs`)
})

test('the fields are locked while a post is on its way', async ({ page }) => {
    const memo = uniqueName('Locked')
    const writes = await holdWrites(page, { call: 'books.postEntry' })
    await openJournal(page)
    await fillEntry(page, memo)
    writes.start()
    await shown(page, 'entry-post').click()
    await writes.accept()
    await writes.arrived()
    for (const id of ['entry-memo', 'entry-line-debit-0', 'entry-line-memo-1', 'entry-date']) {
        await expect(shown(page, id)).not.toBeEditable()
    }
    await expect(shown(page, 'entry-line-account-0')).toBeDisabled()
    await expect(page.getByTestId('entry-add-line')).toHaveCount(0)
    await expect(page.getByTestId('entry-line-menu-0')).toHaveCount(0)
    await writes.accept()
    await expect(shown(page, 'entry-read-only')).toBeVisible()
})

test('text typed while a draft saves stays, and the form stays changed', async ({ page }) => {
    const memo = uniqueName('Typed during save')
    const writes = await holdWrites(page)
    await openJournal(page)
    await makeDraft(page, memo)
    await openEntry(page, memo)
    await shown(page, 'entry-memo').fill(`${memo} sent`)
    writes.start()
    await shown(page, 'entry-save-draft').click()
    await writes.arrived()
    await shown(page, 'entry-memo').fill(`${memo} typed later`)
    writes.stop()
    await writes.accept()
    await expect(shown(page, 'entry-save-draft')).toBeEnabled()
    await expect(shown(page, 'entry-memo')).toHaveValue(`${memo} typed later`)
    await shown(page, 'entry-back').click()
    await page.getByTestId('discard-confirm').click()
    await findItem(page, `${memo} sent`)
})
