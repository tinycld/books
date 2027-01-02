// Void, reverse and correct a posted entry, and what each state of an entry offers
import { expect, holdWrites, type login, PHONE, test } from '@tinycld/core/e2e-helpers'
import { shown } from './helpers/book'
import { accountRow, rowAction, showChart } from './helpers/chart'
import {
    ACCOUNTS,
    backToList,
    entryNumber,
    fillLine,
    findItem,
    listItems,
    makeDraft,
    makePosted,
    openJournal,
    openSecondJournal,
    search,
    uniqueName,
} from './helpers/journal'

type Page = Parameters<typeof login>[0]

async function openPosted(page: Page, memo: string) {
    await findItem(page, memo)
    await listItems(page, memo).click()
    await expect(shown(page, 'entry-read-only')).toBeVisible()
}

/** A phone holds the reversal and the void in "More". */
async function choose(page: Page, action: 'Reverse' | 'Void', isPhone = false) {
    if (isPhone) {
        await shown(page, 'entry-more').click()
        await page.getByRole('menuitem', { name: action, exact: true }).click()
        return
    }
    await shown(page, `entry-${action.toLowerCase()}`).click()
}

const badge = (page: Page) => shown(page, 'entry-badge')
const noButton = (page: Page, id: string) =>
    expect(page.getByTestId(id).filter({ visible: true })).toHaveCount(0)

for (const [sizeName, viewport] of [
    ['desktop', undefined],
    ['phone', PHONE],
] as const) {
    test(`reverse: the dialog validates the date, then posts a mirrored reversal (${sizeName})`, async ({
        page,
    }) => {
        const memo = uniqueName('Reverse me')
        await openJournal(page)
        const number = await makePosted(page, memo)
        await openPosted(page, memo)
        if (viewport) await page.setViewportSize(viewport)

        await choose(page, 'Reverse', !!viewport)
        await expect(page.getByTestId('reverse-memo')).toHaveValue(`Reversal of ${number}`)
        const offered = await page.getByTestId('reverse-date').inputValue()
        await page.getByTestId('reverse-date').fill('2000-01-01')
        await page.getByTestId('reverse-confirm').click()
        await expect(page.getByTestId('reverse-dialog')).toContainText(
            'cannot be dated before the entry'
        )
        await page.getByTestId('reverse-date').fill(offered)
        await page.getByTestId('reverse-confirm').click()

        await expect(shown(page, 'entry-link-reverses')).toHaveText(`Reverses ${number}`)
        await expect(badge(page)).toHaveText('Posted')
        expect(await entryNumber(page)).not.toBe(number)
        // Each side is the other one of the original
        await expect(shown(page, 'entry-line-account-0')).toHaveText(ACCOUNTS.checking)
        await expect(shown(page, 'entry-line-credit-0')).toContainText('$10.00')
        await expect(shown(page, 'entry-line-debit-1')).toContainText('$10.00')

        await shown(page, 'entry-link-reverses').click()
        await expect(shown(page, 'entry-link-reversed-by')).toContainText('Reversed by')
        // A reversed entry is not reversed again
        if (viewport) {
            await shown(page, 'entry-more').click()
            await expect(page.getByRole('menuitem', { name: 'Void', exact: true })).toBeVisible()
            await expect(page.getByRole('menuitem', { name: 'Reverse', exact: true })).toHaveCount(
                0
            )
        } else {
            await expect(shown(page, 'entry-void')).toBeVisible()
            await noButton(page, 'entry-reverse')
        }
    })
}

test('actions: a void entry and its void reversal offer no change', async ({ page }) => {
    const memo = uniqueName('No change')
    await openJournal(page)
    await makePosted(page, memo)
    await openPosted(page, memo)
    await choose(page, 'Void')
    await page.getByTestId('void-confirm').click()
    await expect(badge(page)).toHaveText('Void')
    for (const id of ['entry-edit', 'entry-void', 'entry-reverse']) await noButton(page, id)

    await shown(page, 'entry-link-reversed-by').click()
    await expect(shown(page, 'entry-link-reverses')).toBeVisible()
    for (const id of ['entry-edit', 'entry-void', 'entry-reverse']) await noButton(page, id)
})

test('void: Cancel keeps the entry, Void keeps the number and lists it as Void', async ({
    page,
}) => {
    const memo = uniqueName('Void me')
    await openJournal(page)
    const number = await makePosted(page, memo)
    await openPosted(page, memo)
    await choose(page, 'Void')
    await page
        .getByTestId('void-dialog')
        .getByRole('button', { name: 'Cancel', exact: true })
        .click()
    await expect(page.getByTestId('void-dialog')).toHaveCount(0)
    await expect(badge(page)).toHaveText('Posted')

    await choose(page, 'Void')
    await page.getByTestId('void-confirm').click()
    await expect(badge(page)).toHaveText('Void')
    await expect(shown(page, 'entry-title')).toContainText(number)
    await backToList(page)
    const id = await findItem(page, memo)
    await expect(shown(page, `entries-status-${id}`)).toHaveText('Void')
    await expect(listItems(page, memo)).toContainText(number)
})

test('void: a reversed original refuses and the message shows in the dialog', async ({ page }) => {
    const memo = uniqueName('Reversed void')
    await openJournal(page)
    await makePosted(page, memo)
    await openPosted(page, memo)
    await choose(page, 'Reverse')
    await page.getByTestId('reverse-confirm').click()
    await shown(page, 'entry-link-reverses').click()
    await expect(shown(page, 'entry-link-reversed-by')).toBeVisible()

    await choose(page, 'Void')
    await page.getByTestId('void-confirm').click()
    await expect(page.getByTestId('void-error')).toContainText(/revers/i)
    await page
        .getByTestId('void-dialog')
        .getByRole('button', { name: 'Cancel', exact: true })
        .click()
    await expect(badge(page)).toHaveText('Posted')
})

test('edit: the replacement form keeps the number, leaving writes nothing, posting replaces', async ({
    page,
}) => {
    const memo = uniqueName('Edit me')
    await openJournal(page)
    const number = await makePosted(page, memo)
    await openPosted(page, memo)
    await page.keyboard.press('e')
    await expect(shown(page, 'entry-number')).toHaveText(number)
    await expect(page.getByText(`Posting voids entry ${number}`)).toBeVisible()
    await expect(shown(page, 'entry-memo')).toHaveValue(memo)
    await expect(shown(page, 'entry-line-account-0')).toContainText(ACCOUNTS.checking)
    await expect(shown(page, 'entry-line-debit-0')).toHaveValue('$10.00')
    await shown(page, 'entry-memo').fill(`${memo} changed`)
    await shown(page, 'entry-cancel').click()
    await page.getByTestId('discard-confirm').click()
    await expect(badge(page)).toHaveText('Posted')

    await shown(page, 'entry-edit').click()
    await expect(shown(page, 'entry-memo')).toHaveValue(memo)
    await fillLine(page, 0, { debit: '$12.00' })
    await fillLine(page, 1, { credit: '$12.00' })
    await page.keyboard.press('ControlOrMeta+Enter')
    await expect(shown(page, 'entry-link-replaces')).toHaveText(`Replaces ${number}`)
    await expect(shown(page, 'entry-title')).toContainText(number)
    await expect(badge(page)).toHaveText('Posted')
    await shown(page, 'entry-link-replaces').click()
    await expect(badge(page)).toHaveText('Void')
})

test('a saved correction stays a draft with the number, and its delete keeps the original', async ({
    page,
}) => {
    const memo = uniqueName('Draft correction')
    await openJournal(page)
    const number = await makePosted(page, memo)
    await openPosted(page, memo)
    await shown(page, 'entry-edit').click()
    await expect(shown(page, 'entry-memo')).toHaveValue(memo)
    await shown(page, 'entry-save-draft').click()
    await expect(shown(page, 'entry-more')).toBeVisible()
    await expect(page.getByText(`Replaces entry ${number}.`)).toBeVisible()
    await expect(shown(page, 'entry-number')).toHaveText(number)

    await shown(page, 'entry-more').click()
    await page.getByTestId('entry-delete-draft').click()
    await page.getByTestId('delete-draft-confirm').click()
    await expect(shown(page, 'entries-screen')).toBeVisible()
    await search(page, memo)
    await expect(listItems(page, memo)).toHaveCount(1)
    await expect(listItems(page, memo)).toContainText('Posted')
})

test('reverse: voiding the posted reversal frees the original to be reversed again', async ({
    page,
}) => {
    const memo = uniqueName('Unreverse')
    await openJournal(page)
    await makePosted(page, memo)
    await openPosted(page, memo)
    await page.keyboard.press('r')
    await page.getByTestId('reverse-confirm').click()
    await expect(shown(page, 'entry-link-reverses')).toBeVisible()
    await choose(page, 'Void')
    await page.getByTestId('void-confirm').click()
    await expect(badge(page)).toHaveText('Void')
    await shown(page, 'entry-link-reverses').click()
    await expect(badge(page)).toHaveText('Posted')
    await noButton(page, 'entry-link-reversed-by')
    await expect(shown(page, 'entry-reverse')).toBeVisible()
})

test('reverse: Escape and a backdrop press keep the dialog open while the reverse is in flight', async ({
    page,
}) => {
    const memo = uniqueName('Reverse busy')
    const writes = await holdWrites(page, { call: 'books.reverseEntry' })
    await openJournal(page)
    await makePosted(page, memo)
    await openPosted(page, memo)
    await choose(page, 'Reverse')
    writes.start()
    await page.getByTestId('reverse-confirm').click()
    await writes.arrived()
    // The dialog refuses to close from the moment that it shows that the reversal is on its way
    await expect(page.getByTestId('reverse-confirm')).toBeDisabled()
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('reverse-dialog')).toBeVisible()
    await page.mouse.click(2, 2)
    await expect(page.getByTestId('reverse-dialog')).toBeVisible()
    await writes.accept()
    await expect(page.getByTestId('reverse-dialog')).toHaveCount(0)
    await expect(shown(page, 'entry-link-reverses')).toBeVisible()
})

test('reverse: finishing after the user left the entry does not pull them to the reversal', async ({
    page,
}) => {
    const memo = uniqueName('Reverse left')
    const writes = await holdWrites(page, { call: 'books.reverseEntry' })
    await openJournal(page)
    const number = await makePosted(page, memo)
    await openPosted(page, memo)
    await choose(page, 'Reverse')
    // The dialog offers a day of the next month, and the list ends at today
    const now = new Date()
    const two = (value: number) => String(value).padStart(2, '0')
    await page
        .getByTestId('reverse-date')
        .fill(`${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`)
    writes.start()
    await page.getByTestId('reverse-confirm').click()
    await writes.arrived()
    await page.goBack()
    await expect(shown(page, 'entries-screen')).toBeVisible()
    await writes.accept()
    // The list still has the search that found the original
    await shown(page, 'entries-search').fill('')
    // The reversal is dated today, so it shows at the top of the list
    await expect(listItems(page, `Reversal of ${number}`)).toContainText('Posted')
    await expect(shown(page, 'entries-screen')).toBeVisible()
})

test('reverse: a refused reverse shows the message in the dialog and no entry was made', async ({
    page,
    context,
}) => {
    const memo = uniqueName('Reverse refused')
    await openJournal(page)
    const number = await makePosted(page, memo)
    await openPosted(page, memo)
    await choose(page, 'Reverse')

    const other = await context.newPage()
    await openSecondJournal(other)
    await openPosted(other, memo)
    await choose(other, 'Reverse')
    await other.getByTestId('reverse-memo').fill(`Other page reversed ${number}`)
    await other.getByTestId('reverse-confirm').click()
    await expect(shown(other, 'entry-link-reverses')).toBeVisible()
    await other.close()

    await page.getByTestId('reverse-confirm').click()
    await expect(page.getByTestId('reverse-error')).toContainText('already reversed')
    await page
        .getByTestId('reverse-dialog')
        .getByRole('button', { name: 'Cancel', exact: true })
        .click()
    await backToList(page)
    await search(page, `Reversal of ${number}`)
    await expect(shown(page, 'entries-no-match')).toBeVisible()
})

test('register: a posted entry shows, a draft does not, and a void keeps both lines', async ({
    page,
    context,
}) => {
    const stamp = uniqueName('Register')
    await openJournal(page)
    await makeDraft(page, `${stamp} draft`)
    await makePosted(page, `${stamp} posted`)
    await openPosted(page, `${stamp} posted`)
    const number = await entryNumber(page)

    const other = await context.newPage()
    await openSecondJournal(other)
    await shown(other, 'books-nav-accounts').click()
    await showChart(other)
    await expect(accountRow(other, 'Business Checking')).toBeVisible()
    await rowAction(other, 'Business Checking', 'View register')
    const rowsFor = (memo: string) =>
        other.getByTestId(/^register-row-/).filter({ visible: true, hasText: memo })
    await expect(rowsFor(`${stamp} posted`)).toHaveCount(1)
    await expect(rowsFor(`${stamp} draft`)).toHaveCount(0)

    await choose(page, 'Void')
    await page.getByTestId('void-confirm').click()
    await expect(badge(page)).toHaveText('Void')
    await expect(rowsFor(`Void of ${number}`)).toHaveCount(1)
    await expect(rowsFor(`${stamp} posted`)).toHaveCount(1)
    await other.close()
})

test('a correction of an entry that another correction replaced shows not found', async ({
    page,
    context,
}) => {
    const memo = uniqueName('Edit twice')
    await openJournal(page)
    await makePosted(page, memo)
    await openPosted(page, memo)
    await shown(page, 'entry-edit').click()
    await expect(shown(page, 'entry-memo')).toHaveValue(memo)

    const other = await context.newPage()
    await openSecondJournal(other)
    await openPosted(other, memo)
    await shown(other, 'entry-edit').click()
    await expect(shown(other, 'entry-memo')).toHaveValue(memo)
    await shown(page, 'entry-post').click()
    await expect(shown(page, 'entry-read-only')).toBeVisible()

    // The second correction is refused: its original is void
    await shown(other, 'entry-post').click()
    await expect(shown(other, 'entry-error-summary')).toBeVisible()
    await other.close()
})

test('with no connection, Void and Reverse say why and write nothing', async ({
    page,
    context,
}) => {
    const memo = uniqueName('Offline actions')
    await openJournal(page)
    await makePosted(page, memo)
    await openPosted(page, memo)
    for (const [action, confirm] of [
        ['Void', 'void-confirm'],
        ['Reverse', 'reverse-confirm'],
    ] as const) {
        await context.setOffline(true)
        await choose(page, action)
        await expect(page.getByTestId(confirm)).toBeDisabled()
        await expect(page.getByRole('dialog')).toContainText(/offline/i)
        await context.setOffline(false)
        await expect(page.getByTestId(confirm)).toBeEnabled()
        await page.keyboard.press('Escape')
        await expect(page.getByRole('dialog')).toHaveCount(0)
    }
    await expect(shown(page, 'entry-badge')).toHaveText('Posted')
})
