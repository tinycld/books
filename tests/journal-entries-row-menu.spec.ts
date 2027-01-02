// The menu of a row of the list: what it offers for each state, and the dialogs that it opens over the list
import { expect, holdWrites, type login, PHONE, test } from '@tinycld/core/e2e-helpers'
import { shown } from './helpers/book'
import {
    backToList,
    findItem,
    listItems,
    makeDraft,
    makePosted,
    openJournal,
    openSecondJournal,
    postEntry,
    search,
    uniqueName,
} from './helpers/journal'

type Page = Parameters<typeof login>[0]

const ITEMS = ['open', 'edit', 'reverse', 'void', 'delete'] as const
type Item = (typeof ITEMS)[number]

async function openMenu(page: Page, id: string) {
    await shown(page, `entries-row-menu-${id}`).click()
    await expect(page.getByTestId('entries-menu-open')).toBeVisible()
}

async function expectMenu(page: Page, id: string, offered: readonly Item[]) {
    await openMenu(page, id)
    for (const item of ITEMS) {
        await expect(page.getByTestId(`entries-menu-${item}`)).toHaveCount(
            offered.includes(item) ? 1 : 0
        )
    }
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('entries-menu-open')).toHaveCount(0)
    await expect(shown(page, 'entries-screen')).toBeVisible()
}

async function chooseFromMenu(page: Page, id: string, item: Item) {
    await openMenu(page, id)
    await page.getByTestId(`entries-menu-${item}`).click()
}

async function cancelDialog(page: Page, testId: string) {
    const dialog = page.getByTestId(testId)
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
    await expect(dialog).toHaveCount(0)
}

for (const [sizeName, viewport] of [
    ['desktop', undefined],
    ['phone', PHONE],
] as const) {
    test(`row menu: presses never open the row; Reverse, Void and Delete open dialogs over the list; Open and Edit navigate (${sizeName})`, async ({
        page,
    }) => {
        const stamp = uniqueName('Menu')
        await openJournal(page)
        await makeDraft(page, `${stamp} draft`)
        const number = await makePosted(page, `${stamp} posted`)
        if (viewport) await page.setViewportSize(viewport)

        const posted = await findItem(page, `${stamp} posted`)
        for (const action of ['reverse', 'void'] as const) {
            await chooseFromMenu(page, posted, action)
            await expect(page.getByTestId(`${action}-dialog`)).toBeVisible()
            await expect(shown(page, 'entries-screen')).toBeVisible()
            await cancelDialog(page, `${action}-dialog`)
        }
        const draft = await findItem(page, `${stamp} draft`)
        await chooseFromMenu(page, draft, 'delete')
        await cancelDialog(page, 'delete-draft-dialog')
        await expect(listItems(page, `${stamp} draft`)).toHaveCount(1)

        await findItem(page, `${stamp} posted`)
        await chooseFromMenu(page, posted, 'open')
        await expect(shown(page, 'entry-read-only')).toBeVisible()
        await backToList(page)
        await findItem(page, `${stamp} posted`)
        await chooseFromMenu(page, posted, 'edit')
        await expect(shown(page, 'entry-title')).toHaveText('Journal entry')
        await expect(shown(page, 'entry-number')).toHaveText(number)
    })
}

test('menu contents follow the entry state', async ({ page }) => {
    const stamp = uniqueName('States')
    await openJournal(page)
    await makeDraft(page, `${stamp} draft`)
    await makePosted(page, `${stamp} posted`)
    await expectMenu(page, await findItem(page, `${stamp} draft`), ['open', 'delete'])
    const posted = await findItem(page, `${stamp} posted`)
    await expectMenu(page, posted, ['open', 'edit', 'reverse', 'void'])

    await chooseFromMenu(page, posted, 'reverse')
    await page.getByTestId('reverse-confirm').click()
    await expect(shown(page, 'entry-read-only')).toBeVisible()
    await backToList(page)
    await findItem(page, `${stamp} posted`)
    await expectMenu(page, posted, ['open', 'edit', 'void'])
})

test('Reverse from the menu opens the dialog over the list and opens the reversal', async ({
    page,
}) => {
    const memo = uniqueName('Menu reverse')
    await openJournal(page)
    const number = await makePosted(page, memo)
    const id = await findItem(page, memo)

    await chooseFromMenu(page, id, 'reverse')
    await expect(page.getByTestId('reverse-memo')).toHaveValue(`Reversal of ${number}`)
    await page.getByTestId('reverse-confirm').click()
    await expect(shown(page, 'entry-read-only')).toBeVisible()
    await expect(shown(page, 'entry-link-reverses')).toHaveText(`Reverses ${number}`)
})

test('Void from the menu returns the row to Void in place', async ({ page }) => {
    const memo = uniqueName('Menu void')
    await openJournal(page)
    await makePosted(page, memo)
    const id = await findItem(page, memo)
    // With no search: a searched list draws a changed row anew, which closes a menu that is open then
    await shown(page, 'entries-search').fill('')
    await expect(listItems(page, '').nth(1)).toBeVisible()
    await chooseFromMenu(page, id, 'void')
    await page.getByTestId('void-confirm').click()
    await expect(page.getByTestId('void-dialog')).toHaveCount(0)
    await expect(shown(page, `entries-status-${id}`)).toHaveText('Void')
    await expectMenu(page, id, ['open'])
})

test('Delete on a draft asks, then removes the row', async ({ page }) => {
    const memo = uniqueName('Menu delete')
    await openJournal(page)
    await makeDraft(page, memo)
    const id = await findItem(page, memo)
    await chooseFromMenu(page, id, 'delete')
    await page.getByTestId('delete-draft-confirm').click()
    await expect(page.getByTestId('delete-draft-dialog')).toHaveCount(0)
    await expect(listItems(page, memo)).toHaveCount(0)
})

test('Enter and Space on the focused menu trigger open the menu, not the row', async ({ page }) => {
    const memo = uniqueName('Menu keys')
    await openJournal(page)
    await makeDraft(page, memo)
    const id = await findItem(page, memo)
    for (const key of ['Enter', 'Space']) {
        await shown(page, `entries-row-menu-${id}`).focus()
        await page.keyboard.press(key)
        await expect(page.getByTestId('entries-menu-open')).toBeVisible()
        await expect(shown(page, 'entries-screen')).toBeVisible()
        await page.keyboard.press('Escape')
        await expect(page.getByTestId('entries-menu-open')).toHaveCount(0)
    }
})

test('a dialog left open when the user leaves the list is gone on return (void)', async ({
    page,
}) => {
    const memo = uniqueName('Stale void')
    await openJournal(page)
    await makePosted(page, memo)
    const id = await findItem(page, memo)
    await chooseFromMenu(page, id, 'void')
    await expect(page.getByTestId('void-dialog')).toBeVisible()

    // The dialog covers the sidebar, so the keys of the browser leave
    await page.goBack()
    await expect(page.getByTestId('void-dialog')).toHaveCount(0)
    await page.goForward()
    await expect(shown(page, 'entries-screen')).toBeVisible()
    await expect(page.getByTestId('void-dialog')).toHaveCount(0)
})

test('a dialog left open under a pushed route is gone when the user comes back (void)', async ({
    page,
}) => {
    const memo = uniqueName('Pushed void')
    await openJournal(page)
    await makePosted(page, memo)
    const id = await findItem(page, memo)
    await chooseFromMenu(page, id, 'void')
    await expect(page.getByTestId('void-dialog')).toBeVisible()

    // The dialog covers the button, so the press is sent to it
    await shown(page, 'entries-new').dispatchEvent('click')
    await expect(shown(page, 'entry-screen')).toBeVisible()
    await page.goBack()
    await expect(shown(page, 'entries-screen')).toBeVisible()
    await expect(page.getByTestId('void-dialog')).toHaveCount(0)
})

for (const action of ['reverse', 'void'] as const) {
    test(`a ${action} held in flight, then a push away, never pulls the user anywhere`, async ({
        page,
    }) => {
        const memo = uniqueName(`Held ${action}`)
        const writes = await holdWrites(page, {
            call: action === 'void' ? 'books.voidEntry' : 'books.reverseEntry',
        })
        await openJournal(page)
        await makePosted(page, memo)
        const id = await findItem(page, memo)
        await chooseFromMenu(page, id, action)
        writes.start()
        await page.getByTestId(`${action}-confirm`).click()
        await writes.arrived()

        await shown(page, 'entries-new').dispatchEvent('click')
        await expect(shown(page, 'entry-screen')).toBeVisible()
        await writes.accept()
        await shown(page, 'entry-back').click()
        await expect(shown(page, 'entries-screen')).toBeVisible()
        await expect(page.getByTestId(`${action}-dialog`)).toHaveCount(0)
    })
}

test('a void held in flight closes only its own dialog, not a Reverse opened later on another row', async ({
    page,
}) => {
    const stamp = uniqueName('Targeted close')
    const writes = await holdWrites(page, { call: 'books.voidEntry' })
    await openJournal(page)
    await makePosted(page, `${stamp} first`)
    await makePosted(page, `${stamp} second`)
    const second = await findItem(page, `${stamp} second`)
    const first = await findItem(page, `${stamp} first`)
    await chooseFromMenu(page, first, 'void')
    writes.start()
    await page.getByTestId('void-confirm').click()
    await writes.arrived()

    await shown(page, 'entries-new').dispatchEvent('click')
    await expect(shown(page, 'entry-screen')).toBeVisible()
    await page.goBack()
    await expect(page.getByTestId('void-dialog')).toHaveCount(0)
    await search(page, stamp)
    await chooseFromMenu(page, second, 'reverse')
    await expect(page.getByTestId('reverse-dialog')).toBeVisible()
    await writes.accept()
    await expect(shown(page, `entries-status-${first}`)).toHaveText('Void')
    await expect(page.getByTestId('reverse-dialog')).toBeVisible()
})

test('Delete confirmed on a draft that was posted elsewhere refuses and never deletes the posted entry', async ({
    page,
    context,
}) => {
    const memo = uniqueName('Stale delete')
    const writes = await holdWrites(page)
    await openJournal(page)
    await makeDraft(page, memo)
    const id = await findItem(page, memo)
    await chooseFromMenu(page, id, 'delete')
    writes.start()
    await page.getByTestId('delete-draft-confirm').click()
    await writes.arrived()

    const other = await context.newPage()
    await openSecondJournal(other)
    await findItem(other, memo)
    await listItems(other, memo).click()
    await postEntry(other)
    await other.close()

    await writes.accept()
    const dialog = page.getByTestId('delete-draft-dialog')
    await expect(dialog.getByRole('alert').filter({ hasText: /is posted/ })).toBeVisible()
    await cancelDialog(page, 'delete-draft-dialog')
    await expect(shown(page, `entries-status-${id}`)).toHaveText('Posted')
    await expect(listItems(page, memo)).toHaveCount(1)
})
