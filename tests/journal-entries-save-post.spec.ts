// Save draft, post and "Post & new" through the form, and what the list and the page of the entry then show
import { expect, holdWrites, PHONE, test } from '@tinycld/core/e2e-helpers'
import { shown } from './helpers/book'
import {
    ACCOUNTS,
    backToList,
    fillEntry,
    fillLine,
    findItem,
    listItems,
    makeDraft,
    openJournal,
    openNewEntry,
    postEntry,
    saveDraft,
    search,
    uniqueName,
} from './helpers/journal'

test('a saved draft is in the list as Draft, and posting it gives it a number', async ({
    page,
}) => {
    const memo = uniqueName('Draft then post')
    await openJournal(page)
    await fillEntry(page, memo)
    await saveDraft(page)

    await shown(page, 'entry-back').click()
    await search(page, memo)
    await expect(listItems(page, memo)).toHaveCount(1)
    await expect(listItems(page, memo)).toContainText('Draft')
    await listItems(page, memo).click()

    await postEntry(page)
    await expect(shown(page, 'entry-title')).toHaveText(/Journal entry \d+/)
    await expect(shown(page, 'entry-total-debits')).toHaveText('$10.00')
})

const UNBALANCED = 'Debits and credits must be equal before this entry can be posted.'

test('save draft: moves to the draft, drops the blank line, lists it as Draft', async ({
    page,
}) => {
    const memo = uniqueName('Draft save')
    await openJournal(page)
    await fillEntry(page, memo)
    await shown(page, 'entry-add-line').click()
    await expect(shown(page, 'entry-line-2')).toBeVisible()
    await saveDraft(page)
    await expect(shown(page, 'entry-badge')).toHaveText('Draft')
    await expect(shown(page, 'entry-line-account-0')).toContainText(ACCOUNTS.checking)
    await expect(shown(page, 'entry-line-debit-0')).toHaveValue('$10.00')
    await expect(shown(page, 'entry-line-credit-1')).toHaveValue('$10.00')
    await expect(shown(page, 'entry-line-2')).toHaveCount(0)
    await backToList(page)
    const id = await findItem(page, memo)
    await expect(shown(page, `entries-status-${id}`)).toHaveText('Draft')
    await expect(shown(page, `entries-cell-number-${id}`)).toHaveText('Draft')
})

test('validation: unbalanced blocks Post, the message clears once balanced, and Save draft still saves an unbalanced draft', async ({
    page,
}) => {
    const memo = uniqueName('Unbalanced')
    await openJournal(page)
    await openNewEntry(page)
    await shown(page, 'entry-memo').fill(memo)
    await fillLine(page, 0, { account: ACCOUNTS.checking, debit: '$10.00' })
    await fillLine(page, 1, { account: ACCOUNTS.equity, credit: '$5.00' })
    await shown(page, 'entry-post').click()
    await expect(shown(page, 'entry-error-summary')).toContainText(UNBALANCED)
    // The message goes when the entry balances, without another submit
    await fillLine(page, 1, { credit: '$10.00' })
    await expect(page.getByText(UNBALANCED)).toHaveCount(0)
    await fillLine(page, 1, { credit: '$5.00' })
    await saveDraft(page)
    await backToList(page)
    // One row: the refused post wrote nothing
    const id = await findItem(page, memo)
    await expect(shown(page, `entries-status-${id}`)).toHaveText('Draft')
})

test('validation: fewer than two amount lines blocks Post', async ({ page }) => {
    await openJournal(page)
    await openNewEntry(page)
    await fillLine(page, 0, { account: ACCOUNTS.checking, debit: '$10.00' })
    await shown(page, 'entry-post').click()
    await expect(shown(page, 'entry-error-summary')).toContainText(
        'Enter an amount on at least two lines'
    )
})

test('validation: on a phone the message of the last line is in view after Post', async ({
    page,
}) => {
    await openJournal(page)
    await page.setViewportSize(PHONE)
    await fillEntry(page, uniqueName('Below the fold'))
    await shown(page, 'entry-add-line').click()
    await fillLine(page, 2, { account: ACCOUNTS.rent, memo: 'May rent', debit: 'ten' })
    // Post from a line above, so the form must scroll to the line with the error
    await shown(page, 'entry-line-credit-1').fill('5.00')
    await shown(page, 'entry-post').click()
    await expect(shown(page, 'entry-line-error-2')).toBeInViewport({ ratio: 1 })
})

test('validation: the message of an amount goes when the other side empties it', async ({
    page,
}) => {
    await openJournal(page)
    await openNewEntry(page)
    await fillLine(page, 0, { account: ACCOUNTS.checking, debit: 'ten' })
    await shown(page, 'entry-post').click()
    await expect(shown(page, 'entry-line-error-0')).toContainText('Enter an amount like')
    await fillLine(page, 0, { credit: '$10.00' })
    await expect(shown(page, 'entry-line-debit-0')).toHaveValue('')
    await expect(shown(page, 'entry-line-error-0')).toHaveCount(0)
})

test('validation: a bad entry date and an auto-reverse date not after the entry date show their errors', async ({
    page,
}) => {
    await openJournal(page)
    await fillEntry(page, uniqueName('Dates'))
    await shown(page, 'entry-date').fill('2026-13-45')
    await shown(page, 'entry-save-draft').click()
    await expect(page.getByText('Enter a date as YYYY-MM-DD').first()).toBeVisible()
    await shown(page, 'entry-date').fill('2026-10-12')
    await shown(page, 'entry-auto-reverse').fill('2026-10-12')
    await shown(page, 'entry-save-draft').click()
    await expect(
        page.getByText('The auto-reverse date must be after the entry date').first()
    ).toBeVisible()
    await expect(shown(page, 'entry-more')).toHaveCount(0)
})

test('validation: a memo past the limit shows under its own field and nothing is sent', async ({
    page,
}) => {
    const writes = await holdWrites(page)
    await openJournal(page)
    await fillEntry(page, uniqueName('Long memo'))
    writes.start()
    await shown(page, 'entry-line-memo-1').fill('m'.repeat(1001))
    await shown(page, 'entry-save-draft').click()
    await expect(shown(page, 'entry-line-error-1')).toContainText(
        'A line memo can have at most 1000 characters'
    )
    await shown(page, 'entry-line-memo-1').fill('short')
    await shown(page, 'entry-memo').fill('m'.repeat(4001))
    await shown(page, 'entry-save-draft').click()
    await expect(page.getByText('A memo can have at most 4000 characters').first()).toBeVisible()
    await expect(shown(page, 'entry-line-error-1')).toHaveCount(0)
    expect(writes.count()).toBe(0)
})

test('a field-keyed server refusal shows its message at the field', async ({ page }) => {
    const writes = await holdWrites(page)
    await openJournal(page)
    await fillEntry(page, uniqueName('Field refusal'))
    writes.start()
    await shown(page, 'entry-save-draft').click()
    await writes.refuse({
        code: 'rejected',
        reason: 'post_auto_reverse',
        message: 'Auto-reverse date is not valid.',
        field: 'auto_reverse_on',
    })
    await expect(page.getByText('Auto-reverse date is not valid.').first()).toBeVisible()
    await expect(shown(page, 'entry-more')).toHaveCount(0)
})

test('a refused post keeps the draft, and the next Post uses it', async ({ page }) => {
    const memo = uniqueName('Refused post')
    const writes = await holdWrites(page, { call: 'books.postEntry' })
    await openJournal(page)
    await fillEntry(page, memo)
    writes.start()
    await shown(page, 'entry-post').click()
    // The first write is the draft, the second the post
    await writes.arrived()
    await writes.accept()
    await writes.refuse({
        code: 'rejected',
        reason: 'post_closed',
        message: 'The books are closed.',
    })
    await expect(shown(page, 'entry-error-summary')).toContainText('The books are closed.')
    await expect(shown(page, 'entry-memo')).toHaveValue(memo)
    writes.stop()
    await postEntry(page)
    await backToList(page)
    const id = await findItem(page, memo)
    await expect(shown(page, `entries-status-${id}`)).toHaveText('Posted')
})

test('a lost answer of a post shows the posted entry', async ({ page }) => {
    const memo = uniqueName('Lost post')
    const writes = await holdWrites(page, { call: 'books.postEntry' })
    await openJournal(page)
    await makeDraft(page, memo)
    await findItem(page, memo)
    await listItems(page, memo).click()
    writes.start()
    await shown(page, 'entry-post').click()
    await writes.loseAnswer()
    await expect(shown(page, 'entry-read-only')).toBeVisible()
    await expect(shown(page, 'entry-title')).toHaveText(/Journal entry \d+/)
})

test('a post offline says why, and writes nothing', async ({ page, context }) => {
    const memo = uniqueName('Offline post')
    await openJournal(page)
    await fillEntry(page, memo)
    await context.setOffline(true)
    await shown(page, 'entry-post').click()
    await expect(shown(page, 'entry-error-summary')).toContainText(
        'The draft is not saved: you are offline'
    )
    await context.setOffline(false)
    await expect(shown(page, 'entry-memo')).toHaveValue(memo)
})

test('cancel: leaves at once when clean, asks to discard when edited', async ({ page }) => {
    await openJournal(page)
    await openNewEntry(page)
    await shown(page, 'entry-cancel').click()
    await expect(shown(page, 'entries-screen')).toBeVisible()
    await openNewEntry(page)
    await shown(page, 'entry-memo').fill('Keep this memo')
    await shown(page, 'entry-cancel').click()
    await expect(page.getByTestId('discard-dialog')).toBeVisible()
    await page.getByRole('button', { name: 'Keep editing' }).click()
    await expect(page.getByTestId('discard-dialog')).toHaveCount(0)
    await expect(shown(page, 'entry-memo')).toHaveValue('Keep this memo')
    await shown(page, 'entry-cancel').click()
    await page.getByTestId('discard-confirm').click()
    await expect(shown(page, 'entries-screen')).toBeVisible()
})

test('double click on Save draft writes one entry', async ({ page }) => {
    const memo = uniqueName('Double save')
    await openJournal(page)
    await fillEntry(page, memo)
    await shown(page, 'entry-save-draft').dblclick()
    await expect(shown(page, 'entry-more')).toBeVisible()
    await backToList(page)
    await search(page, memo)
    await expect(listItems(page, memo)).toHaveCount(1)
})

test('leaving while a save is in flight does not navigate to the draft afterwards', async ({
    page,
}) => {
    const writes = await holdWrites(page)
    await openJournal(page)
    await fillEntry(page, uniqueName('Leave mid save'))
    writes.start()
    await shown(page, 'entry-save-draft').click()
    await writes.arrived()
    // Nothing was typed after the press of Save, so the way out asks nothing
    await shown(page, 'entry-back').click()
    await expect(shown(page, 'entries-screen')).toBeVisible()
    await writes.accept()
    await search(page, 'Leave mid save')
    await expect(shown(page, 'entries-screen')).toBeVisible()
    await expect(page.getByTestId('entry-screen').filter({ visible: true })).toHaveCount(0)
})

test('cancel after a refused post leaves without asking, the draft is already saved', async ({
    page,
}) => {
    const writes = await holdWrites(page, { call: 'books.postEntry' })
    await openJournal(page)
    await fillEntry(page, uniqueName('Cancel saved'))
    writes.start()
    await shown(page, 'entry-post').click()
    await writes.arrived()
    await writes.accept()
    await writes.refuse({
        code: 'rejected',
        reason: 'post_closed',
        message: 'The books are closed.',
    })
    await expect(shown(page, 'entry-error-summary')).toContainText('The books are closed.')
    await shown(page, 'entry-cancel').click()
    await expect(shown(page, 'entries-screen')).toBeVisible()
    await expect(page.getByTestId('discard-dialog')).toHaveCount(0)
})

for (const [sizeName, viewport] of [
    ['desktop', undefined],
    ['phone', PHONE],
] as const) {
    test(`post and new: posts, then opens a fresh form (${sizeName})`, async ({ page }) => {
        const memo = uniqueName('Post and new')
        await openJournal(page)
        if (viewport) await page.setViewportSize(viewport)
        await fillEntry(page, memo)
        // A phone holds "Post & new" in "More"; a wide screen also takes the key
        if (viewport) {
            await shown(page, 'entry-more').click()
            await page.getByTestId('entry-post-new').click()
        } else await page.keyboard.press('ControlOrMeta+Shift+Enter')
        await expect(shown(page, 'entry-title')).toHaveText('New journal entry')
        await expect(shown(page, 'entry-memo')).toHaveValue('')
        await expect(shown(page, 'entry-line-account-0')).toContainText('Choose account')
        await shown(page, 'entry-back').click()
        const id = await findItem(page, memo)
        await expect(shown(page, `entries-status-${id}`)).toHaveText('Posted')
    })

    test(`validation: a line with an amount but no account shows its error under the line (${sizeName})`, async ({
        page,
    }) => {
        await openJournal(page)
        if (viewport) await page.setViewportSize(viewport)
        await openNewEntry(page)
        await fillLine(page, 0, { account: ACCOUNTS.checking, debit: '$10.00' })
        await fillLine(page, 1, { credit: '$10.00' })
        await shown(page, 'entry-save-draft').click()
        await expect(shown(page, 'entry-line-error-1')).toContainText('Choose an account')
        await expect(shown(page, 'entry-line-error-0')).toHaveCount(0)
    })
}

test('after a refused post, a changed line clears the refusal and Cancel asks again', async ({
    page,
}) => {
    const memo = uniqueName('Stale refusal')
    const writes = await holdWrites(page, { call: 'books.postEntry' })
    await openJournal(page)
    await fillEntry(page, memo)
    writes.start()
    await shown(page, 'entry-post').click()
    await writes.arrived()
    await writes.accept()
    await writes.refuse({ code: 'rejected', reason: 'post_closed', message: 'Books are closed.' })
    await expect(shown(page, 'entry-error-summary')).toContainText('Books are closed.')
    await fillLine(page, 1, { credit: '11.00' })
    await expect(page.getByText('Books are closed.')).toHaveCount(0)
    await shown(page, 'entry-cancel').click()
    await expect(page.getByTestId('discard-dialog')).toBeVisible()
})

test('a save offline says that the draft is not saved, keeps the text, and works after', async ({
    page,
    context,
}) => {
    const memo = uniqueName('Offline draft')
    await openJournal(page)
    await fillEntry(page, memo)
    await context.setOffline(true)
    await shown(page, 'entry-save-draft').click()
    await expect(shown(page, 'entry-error-summary')).toContainText('The draft is not saved')
    await expect(shown(page, 'entry-memo')).toHaveValue(memo)
    await context.setOffline(false)
    await saveDraft(page)
    await backToList(page)
    await findItem(page, memo)
})

for (const lost of ['loseAnswer', 'loseWrite'] as const) {
    test(`a second save after ${lost} makes one entry`, async ({ page }) => {
        const memo = uniqueName('Lost save')
        const writes = await holdWrites(page)
        await openJournal(page)
        await fillEntry(page, memo)
        writes.start()
        await shown(page, 'entry-save-draft').click()
        await writes[lost]()
        writes.stop()
        await expect(shown(page, 'entry-error-summary')).toContainText('did not answer')
        await expect(shown(page, 'entry-memo')).toHaveValue(memo)
        await saveDraft(page)
        await backToList(page)
        await findItem(page, memo)
    })
}
