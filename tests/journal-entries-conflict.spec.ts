// A draft that another page changed after this one opened it: nothing is written, and what was typed stays
import { expect, holdWrites, type login, PHONE, test } from '@tinycld/core/e2e-helpers'
import { shown } from './helpers/book'
import {
    fillLine,
    findItem,
    listItems,
    makeDraft,
    openJournal,
    openSecondJournal,
    saveDraft,
    uniqueName,
} from './helpers/journal'

type Page = Parameters<typeof login>[0]
type Context = ReturnType<Page['context']>

const CONFLICT = 'This entry changed after you opened it'

async function openDraft(page: Page, memo: string) {
    await findItem(page, memo)
    await listItems(page, memo).click()
    await expect(shown(page, 'entry-memo')).toHaveValue(memo)
}

/** A second page opens the same draft and saves $200.00 on both sides. */
async function changeElsewhere(context: Context, memo: string) {
    const other = await context.newPage()
    await openSecondJournal(other)
    await openDraft(other, memo)
    await fillLine(other, 0, { debit: '$200.00' })
    await fillLine(other, 1, { credit: '$200.00' })
    await saveDraft(other)
    await expect(shown(other, 'entry-save-draft')).toBeEnabled()
    await other.close()
}

async function typeAmounts(page: Page, amount: string) {
    await fillLine(page, 0, { debit: amount })
    await fillLine(page, 1, { credit: amount })
}

for (const [sizeName, viewport] of [
    ['desktop', undefined],
    ['phone', PHONE],
] as const) {
    test(`a stale post is refused, keeps what was typed, and posts after a reload (${sizeName})`, async ({
        page,
        context,
    }) => {
        const memo = uniqueName('Conflict')
        await openJournal(page)
        await makeDraft(page, memo, '$100.00')
        await openDraft(page, memo)
        if (viewport) await page.setViewportSize(viewport)
        await changeElsewhere(context, memo)
        await shown(page, 'entry-memo').fill(`${memo} reviewed`)
        await shown(page, 'entry-post').click()
        await expect(shown(page, 'entry-conflict')).toContainText(CONFLICT)
        await expect(shown(page, 'entry-badge')).toHaveText('Draft')
        await expect(shown(page, 'entry-memo')).toHaveValue(`${memo} reviewed`)

        await shown(page, 'entry-conflict-load').click()
        await expect(page.getByTestId('entry-conflict')).toHaveCount(0)
        await expect(shown(page, 'entry-line-debit-0')).toHaveValue(/200\.00/)
        await expect(shown(page, 'entry-memo')).toHaveValue(memo)
        await shown(page, 'entry-post').click()
        await expect(shown(page, 'entry-read-only')).toBeVisible()
        await expect(shown(page, 'entry-badge')).toHaveText('Posted')
    })
}

test('a stale save that changes only amounts is refused and overwrites nothing', async ({
    page,
    context,
}) => {
    const memo = uniqueName('Conflict lines')
    await openJournal(page)
    await makeDraft(page, memo, '$100.00')
    await openDraft(page, memo)
    await changeElsewhere(context, memo)
    await typeAmounts(page, '$300.00')
    await shown(page, 'entry-save-draft').click()
    await expect(shown(page, 'entry-conflict')).toContainText(CONFLICT)
    await expect(shown(page, 'entry-line-debit-0')).toHaveValue(/300\.00/)
    await shown(page, 'entry-conflict-load').click()
    await expect(page.getByTestId('entry-conflict')).toHaveCount(0)
    await expect(shown(page, 'entry-line-debit-0')).toHaveValue(/200\.00/)
})

test('another page adds lines to the open draft: a memo-only save is refused and keeps them', async ({
    page,
    context,
}) => {
    const memo = uniqueName('Two pages')
    await openJournal(page)
    await makeDraft(page, memo)
    await openDraft(page, memo)

    const other = await context.newPage()
    await openSecondJournal(other)
    await openDraft(other, memo)
    await shown(other, 'entry-add-line').click()
    await fillLine(other, 2, { account: '1000 Business Checking', debit: '$1.00', memo: 'two' })
    await shown(other, 'entry-add-line').click()
    await fillLine(other, 3, { account: "3000 Owner's Equity", credit: '$1.00' })
    await saveDraft(other)
    await expect(shown(other, 'entry-save-draft')).toBeEnabled()
    await other.close()

    await shown(page, 'entry-memo').fill(`${memo} edited`)
    await shown(page, 'entry-save-draft').click()
    await expect(shown(page, 'entry-conflict')).toContainText(CONFLICT)
    await expect(shown(page, 'entry-memo')).toHaveValue(`${memo} edited`)
    await shown(page, 'entry-conflict-load').click()
    await expect(shown(page, 'entry-memo')).toHaveValue(memo)
    await expect(shown(page, 'entry-line-memo-2')).toHaveValue('two')
    await expect(shown(page, 'entry-line-credit-3')).toHaveValue('$1.00')
})

test('a second save of this page is no conflict of its own', async ({ page }) => {
    const memo = uniqueName('Own write')
    const writes = await holdWrites(page)
    await openJournal(page)
    await makeDraft(page, memo)
    await openDraft(page, memo)
    writes.start()
    await shown(page, 'entry-memo').fill(`${memo} once`)
    await shown(page, 'entry-save-draft').click()
    await writes.arrived()
    await writes.accept()
    writes.stop()
    await expect(shown(page, 'entry-save-draft')).toBeEnabled()
    await shown(page, 'entry-memo').fill(`${memo} twice`)
    await shown(page, 'entry-save-draft').click()
    await expect(shown(page, 'entry-save-draft')).toBeEnabled()
    await expect(page.getByTestId('entry-conflict')).toHaveCount(0)
    await shown(page, 'entry-back').click()
    await expect(shown(page, 'entries-screen')).toBeVisible()
    await findItem(page, `${memo} twice`)
})
