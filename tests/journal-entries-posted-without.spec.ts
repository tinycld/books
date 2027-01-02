// A press after the entry was posted ends as a success only when the posted entry holds what this press has. Else the
// form stays with its text and says what is stored
import { expect, holdWrites, type login, test } from '@tinycld/core/e2e-helpers'
import { shown } from './helpers/book'
import { setCustomer } from './helpers/elsewhere'
import {
    backToList,
    fillEntry,
    findItem,
    listItems,
    makeDraft,
    makePosted,
    openJournal,
    openSecondJournal,
    uniqueName,
} from './helpers/journal'
import { writtenLines } from './helpers/many'

type Page = Parameters<typeof login>[0]
type Context = ReturnType<Page['context']>
type Writes = Awaited<ReturnType<typeof holdWrites>>

const WITHOUT = /Entry \d+ is posted, without your last changes/

/** The post of this press is stored, and the page learns only that no answer came. */
async function postAndLose(page: Page, writes: Writes, button = 'entry-post') {
    writes.start()
    await shown(page, button).click()
    await writes.accept()
    await writes.loseAnswer()
    writes.stop()
    await expect(shown(page, 'entry-error-summary')).toContainText('did not answer')
}

async function changeAll(page: Page, memo: string) {
    await shown(page, 'entry-memo').fill(memo)
    await shown(page, 'entry-line-debit-0').fill('25.00')
    await shown(page, 'entry-line-credit-1').fill('25.00')
}

async function expectKept(page: Page, memo: string) {
    await expect(shown(page, 'entry-elsewhere')).toContainText(WITHOUT)
    await expect(shown(page, 'entry-memo')).toHaveValue(memo)
    await expect(shown(page, 'entry-line-debit-0')).toHaveValue(/25\.00/)
}

/** The link drops the text: one posted entry, with the amounts of before. */
async function openStored(page: Page, memo: string) {
    await shown(page, 'entry-elsewhere-open').click()
    await expect(shown(page, 'entry-badge')).toHaveText('Posted')
    await expect(page.getByText('10.00').first()).toBeVisible()
    await backToList(page)
    await findItem(page, memo)
}

async function openEntry(page: Page, memo: string) {
    await findItem(page, memo)
    await listItems(page, memo).click()
    await expect(shown(page, 'entry-screen')).toBeVisible()
}

async function elsewhere(context: Context, memo: string) {
    const other = await context.newPage()
    await openSecondJournal(other)
    await openEntry(other, memo)
    return other
}

for (const button of ['entry-post', 'entry-save-draft']) {
    test(`a lost post of a new entry, then a changed form and ${button}: it says what is stored`, async ({
        page,
    }) => {
        const memo = uniqueName('Posted without')
        const writes = await holdWrites(page, { call: 'books.postEntry' })
        await openJournal(page)
        await fillEntry(page, memo)
        await postAndLose(page, writes)
        await changeAll(page, `${memo} new text`)
        await shown(page, button).click()
        await expectKept(page, `${memo} new text`)
        // A second press makes no new entry
        await shown(page, button).click()
        await expectKept(page, `${memo} new text`)
        await openStored(page, memo)
    })
}

test('a lost Post & new, then a changed form: the form stays', async ({ page }) => {
    const memo = uniqueName('Post and new')
    const writes = await holdWrites(page, { call: 'books.postEntry' })
    await openJournal(page)
    await fillEntry(page, memo)
    await postAndLose(page, writes, 'entry-post-new')
    await changeAll(page, `${memo} new text`)
    await shown(page, 'entry-post-new').click()
    await expectKept(page, `${memo} new text`)
    await openStored(page, memo)
})

test('a lost post of a correction, then a changed form: it says what is stored', async ({
    page,
}) => {
    const memo = uniqueName('Posted correction')
    const writes = await holdWrites(page, { call: 'books.postEntry' })
    await openJournal(page)
    await makePosted(page, memo)
    await findItem(page, memo)
    await listItems(page, memo).click()
    await shown(page, 'entry-edit').click()
    await shown(page, 'entry-memo').fill(`${memo} corrected`)
    await postAndLose(page, writes)
    await changeAll(page, `${memo} new text`)
    await shown(page, 'entry-post').click()
    await expectKept(page, `${memo} new text`)
})

test('another person posts the draft between the presses: the changed form stays', async ({
    page,
    context,
}) => {
    const memo = uniqueName('Posted by another')
    const writes = await holdWrites(page)
    await openJournal(page)
    await makeDraft(page, memo)
    await openEntry(page, memo)
    await shown(page, 'entry-memo').fill(`${memo} mine`)
    writes.start()
    await shown(page, 'entry-save-draft').click()
    await writes.loseAnswer()
    writes.stop()
    await expect(shown(page, 'entry-error-summary')).toContainText('did not answer')
    await shown(page, 'entry-memo').fill(`${memo} mine again`)
    const other = await elsewhere(context, `${memo} mine`)
    await shown(other, 'entry-post').click()
    await expect(shown(other, 'entry-read-only')).toBeVisible()
    await other.close()
    await expect(shown(page, 'entry-elsewhere')).toContainText(WITHOUT)
    await expect(shown(page, 'entry-memo')).toHaveValue(`${memo} mine again`)
})

test('a lost post, then another party on a line: the same text does not end as posted', async ({
    page,
    context,
    server,
}) => {
    const memo = uniqueName('Other party')
    const writes = await holdWrites(page, { call: 'books.postEntry' })
    const lines = writtenLines(page)
    await openJournal(page)
    await fillEntry(page, memo)
    writes.start()
    await shown(page, 'entry-post').click()
    await writes.accept()
    await writes.loseWrite()
    writes.stop()
    await expect(shown(page, 'entry-error-summary')).toContainText('did not answer')

    await setCustomer(server, lines[0]?.id ?? '', memo)
    const other = await elsewhere(context, memo)
    await shown(other, 'entry-post').click()
    await expect(shown(other, 'entry-read-only')).toBeVisible()
    await other.close()

    await shown(page, 'entry-post').click()
    await expect(shown(page, 'entry-elsewhere')).toContainText(WITHOUT)
    await expect(shown(page, 'entry-memo')).toHaveValue(memo)
})

for (const action of ['posts', 'deletes'] as const) {
    test(`another person ${action} the draft while text is not saved: the form stays until a choice`, async ({
        page,
        context,
    }) => {
        const memo = uniqueName(`Gone ${action}`)
        await openJournal(page)
        await makeDraft(page, memo)
        await openEntry(page, memo)
        await shown(page, 'entry-line-memo-0').fill('not saved')
        const other = await elsewhere(context, memo)
        if (action === 'posts') {
            await shown(other, 'entry-post').click()
            await expect(shown(other, 'entry-read-only')).toBeVisible()
        } else {
            await shown(other, 'entry-more').click()
            await other.getByTestId('entry-delete-draft').click()
            await other.getByTestId('delete-draft-confirm').click()
            await expect(shown(other, 'entries-screen')).toBeVisible()
        }
        await other.close()
        const said = action === 'posts' ? WITHOUT : /This draft was deleted/
        await expect(shown(page, 'entry-elsewhere')).toContainText(said)
        await expect(shown(page, 'entry-line-memo-0')).toHaveValue('not saved')
        if (action === 'deletes') {
            // Nothing can be saved, so there is no press that could answer with another text
            await expect(page.getByTestId('entry-save-draft')).toHaveCount(0)
            await expect(page.getByTestId('entry-post')).toHaveCount(0)
            await shown(page, 'entry-line-memo-0').press('ControlOrMeta+Enter')
            await shown(page, 'entry-line-memo-0').press('ControlOrMeta+s')
            await expect(page.getByTestId('entry-error-summary')).toHaveCount(0)
        }
        await shown(page, 'entry-elsewhere-open').click()
        if (action === 'posts') await expect(shown(page, 'entry-badge')).toHaveText('Posted')
        else await expect(shown(page, 'entries-screen')).toBeVisible()
        await expect(page.getByTestId('discard-confirm')).toHaveCount(0)
    })
}
