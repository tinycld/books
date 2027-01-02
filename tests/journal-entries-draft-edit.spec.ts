// A saved draft on its own screen: its changes, its delete, what another page does to it and what stays typed
import {
    appShell,
    expect,
    holdWrites,
    type login,
    navigateToPackage,
    PHONE,
    signInWith,
    signOut,
    TEST_COLLABORATOR_EMAIL,
    TEST_COLLABORATOR_PASSWORD,
    TEST_USER_EMAIL,
    TEST_USER_PASSWORD,
    test,
} from '@tinycld/core/e2e-helpers'
import { openBooks, shown } from './helpers/book'
import {
    ACCOUNTS,
    backToList,
    entryNumber,
    fillEntry,
    fillLine,
    findItem,
    listItems,
    makeDraft,
    openJournal,
    openNewEntry,
    openSecondJournal,
    postEntry,
    saveDraft,
    search,
    showList,
    uniqueName,
} from './helpers/journal'

type Page = Parameters<typeof login>[0]

async function openDraft(page: Page, memo: string) {
    await findItem(page, memo)
    await listItems(page, memo).click()
    await expect(shown(page, 'entry-memo')).toHaveValue(memo)
}

async function chooseDeleteDraft(page: Page) {
    await shown(page, 'entry-more').click()
    await page.getByTestId('entry-delete-draft').click()
    await expect(page.getByTestId('delete-draft-dialog')).toBeVisible()
}

async function secondPage(page: Page, memo: string) {
    const other = await page.context().newPage()
    await openSecondJournal(other)
    await openDraft(other, memo)
    return other
}

async function removeLine(page: Page, index: number) {
    await shown(page, `entry-line-menu-${index}`).click()
    await page.getByRole('menuitem', { name: 'Delete line', exact: true }).click()
}

const lineRows = (page: Page) => page.getByTestId(/^entry-line-\d+$/).filter({ visible: true })

for (const [sizeName, viewport] of [
    ['desktop', undefined],
    ['phone', PHONE],
] as const) {
    test(`edit: memo, an added line and a removed line persist in order (${sizeName})`, async ({
        page,
    }) => {
        const memo = uniqueName('Edit draft')
        await openJournal(page)
        await makeDraft(page, memo)
        await openDraft(page, memo)
        if (viewport) await page.setViewportSize(viewport)
        await shown(page, 'entry-memo').fill(`${memo} edited`)
        await shown(page, 'entry-add-line').click()
        await fillLine(page, 2, { account: ACCOUNTS.equity, credit: '$4.00', memo: 'added four' })
        await shown(page, 'entry-add-line').click()
        await fillLine(page, 3, { account: ACCOUNTS.equity, credit: '$6.00' })
        await removeLine(page, 1)
        await shown(page, 'entry-save-draft').click()
        await backToList(page)
        await openDraft(page, `${memo} edited`)
        await expect(lineRows(page)).toHaveCount(3)
        await expect(shown(page, 'entry-line-account-0')).toContainText(ACCOUNTS.checking)
        await expect(shown(page, 'entry-line-debit-0')).toHaveValue('$10.00')
        await expect(shown(page, 'entry-line-credit-1')).toHaveValue('$4.00')
        await expect(shown(page, 'entry-line-memo-1')).toHaveValue('added four')
        await expect(shown(page, 'entry-line-credit-2')).toHaveValue('$6.00')
    })
}

test("delete: the menu's Cancel keeps the draft; Delete removes it without a not-found flash", async ({
    page,
}) => {
    const memo = uniqueName('Delete draft')
    await openJournal(page)
    await makeDraft(page, memo)
    await openDraft(page, memo)
    await page.keyboard.press('ControlOrMeta+Backspace')
    await page
        .getByTestId('delete-draft-dialog')
        .getByRole('button', { name: 'Cancel', exact: true })
        .click()
    await expect(page.getByTestId('delete-draft-dialog')).toHaveCount(0)
    await expect(shown(page, 'entry-memo')).toHaveValue(memo)
    await chooseDeleteDraft(page)
    await page.evaluate(() => {
        const seen = { notFound: false }
        new MutationObserver(() => {
            if (document.querySelector('[data-testid="entry-not-found"]')) seen.notFound = true
        }).observe(document.body, { subtree: true, childList: true })
        Object.assign(window, { seenWhileDeleting: seen })
    })
    await page.getByTestId('delete-draft-confirm').click()
    await expect(shown(page, 'entries-screen')).toBeVisible()
    await search(page, memo)
    await expect(listItems(page, memo)).toHaveCount(0)
    const seen = await page.evaluate(
        () => (window as unknown as { seenWhileDeleting: { notFound: boolean } }).seenWhileDeleting
    )
    expect(seen).toEqual({ notFound: false })
})

test('realtime: a post in another page turns the open draft into the read view', async ({
    page,
}) => {
    const memo = uniqueName('Realtime draft')
    await openJournal(page)
    await makeDraft(page, memo)
    await openDraft(page, memo)
    const other = await secondPage(page, memo)
    await postEntry(other)
    await other.close()
    await expect(shown(page, 'entry-read-only')).toBeVisible()
    await expect(shown(page, 'entry-badge')).toHaveText('Posted')
    expect(await entryNumber(page)).not.toBe('')
})

test('realtime: a post in another page updates the open list row', async ({ page }) => {
    const memo = uniqueName('Realtime row')
    await openJournal(page)
    await makeDraft(page, memo)
    const id = await findItem(page, memo)
    await expect(shown(page, `entries-status-${id}`)).toHaveText('Draft')
    const other = await secondPage(page, memo)
    await postEntry(other)
    await other.close()
    await expect(shown(page, `entries-status-${id}`)).toHaveText('Posted')
    await expect(shown(page, `entries-cell-number-${id}`)).not.toHaveText('Draft')
})

test('a draft deleted from another page shows entry-not-found, not an editable ghost', async ({
    page,
}) => {
    const memo = uniqueName('Deleted elsewhere')
    await openJournal(page)
    await makeDraft(page, memo)
    await openDraft(page, memo)
    const other = await secondPage(page, memo)
    await chooseDeleteDraft(other)
    await other.getByTestId('delete-draft-confirm').click()
    await expect(shown(other, 'entries-screen')).toBeVisible()
    await other.close()
    await expect(shown(page, 'entry-not-found')).toBeVisible()
    await expect(page.getByTestId('entry-memo').filter({ visible: true })).toHaveCount(0)
})

test('a refused post of an open draft keeps the typed values and shows the message', async ({
    page,
}) => {
    const memo = uniqueName('Refused open post')
    const writes = await holdWrites(page, { call: 'books.postEntry' })
    await openJournal(page)
    await makeDraft(page, memo)
    await openDraft(page, memo)
    writes.start()
    await shown(page, 'entry-memo').fill(`${memo} typed`)
    await shown(page, 'entry-post').click()
    await writes.arrived()
    await writes.accept()
    await writes.refuse({
        code: 'rejected',
        reason: 'post_closed',
        message: 'The books are closed.',
    })
    await expect(shown(page, 'entry-error-summary')).toContainText('The books are closed.')
    await expect(shown(page, 'entry-memo')).toHaveValue(`${memo} typed`)
    await expect(page.getByTestId('entry-read-only')).toHaveCount(0)
})

test('delete: a refused delete keeps the dialog open with the message', async ({ page }) => {
    const memo = uniqueName('Refused delete')
    const writes = await holdWrites(page)
    await openJournal(page)
    await makeDraft(page, memo)
    await openDraft(page, memo)
    await chooseDeleteDraft(page)
    writes.start()
    await page.getByTestId('delete-draft-confirm').click()
    await writes.refuse({
        code: 'rejected',
        reason: 'draft_delete',
        message: 'This draft cannot be deleted right now.',
    })
    await expect(page.getByTestId('delete-draft-dialog')).toContainText(
        'This draft cannot be deleted right now.'
    )
    await expect(shown(page, 'entry-screen')).toBeVisible()
})

test('delete: while held, Escape and the backdrop keep the dialog and a double click deletes once', async ({
    page,
}) => {
    const memo = uniqueName('Held delete')
    const writes = await holdWrites(page)
    await openJournal(page)
    await makeDraft(page, memo)
    await openDraft(page, memo)
    await chooseDeleteDraft(page)
    writes.start()
    await page.getByTestId('delete-draft-confirm').dblclick()
    await writes.arrived()
    await page.keyboard.press('Escape')
    await page.mouse.click(2, 2)
    await expect(page.getByTestId('delete-draft-dialog')).toBeVisible()
    expect(writes.count()).toBe(1)
    await writes.accept()
    await expect(shown(page, 'entries-screen')).toBeVisible()
})

test('Save draft twice on one screen keeps one copy of an added line', async ({ page }) => {
    const memo = uniqueName('Save twice')
    await openJournal(page)
    await makeDraft(page, memo)
    await openDraft(page, memo)
    await shown(page, 'entry-add-line').click()
    await fillLine(page, 2, { account: ACCOUNTS.equity, credit: '$1.00' })
    await shown(page, 'entry-save-draft').click()
    await expect(shown(page, 'entry-save-draft')).toBeEnabled()
    await shown(page, 'entry-memo').fill(`${memo} again`)
    await shown(page, 'entry-save-draft').click()
    await expect(shown(page, 'entry-save-draft')).toBeEnabled()
    await backToList(page)
    await openDraft(page, `${memo} again`)
    await expect(lineRows(page)).toHaveCount(3)
})

test('back on the draft screen: leaves directly when clean, asks first when edited', async ({
    page,
}) => {
    const memo = uniqueName('Back draft')
    await openJournal(page)
    await makeDraft(page, memo)
    await openDraft(page, memo)
    await backToList(page)
    await expect(page.getByTestId('discard-dialog')).toHaveCount(0)
    await openDraft(page, memo)
    await shown(page, 'entry-memo').fill(`${memo} typed`)
    await shown(page, 'entry-back').click()
    await page.getByTestId('discard-confirm').click()
    await expect(shown(page, 'entries-screen')).toBeVisible()
    await openDraft(page, memo)
})

test('delete while a save is held never reports the entry missing', async ({ page }) => {
    const memo = uniqueName('Delete during save')
    const writes = await holdWrites(page)
    await openJournal(page)
    await makeDraft(page, memo)
    await openDraft(page, memo)
    writes.start()
    await shown(page, 'entry-memo').fill(`${memo} typed`)
    await shown(page, 'entry-save-draft').click()
    await writes.arrived()
    await chooseDeleteDraft(page)
    // The delete goes to the server while the save is still held
    writes.stop()
    await page.getByTestId('delete-draft-confirm').click()
    await expect(shown(page, 'entries-screen')).toBeVisible()
    await writes.accept()
    await expect(shown(page, 'entries-screen')).toBeVisible()
    await expect(page.getByTestId('entry-not-found')).toHaveCount(0)
})

test('back while a save is held with a typed memo still asks to discard', async ({ page }) => {
    const memo = uniqueName('Back during save')
    const writes = await holdWrites(page)
    await openJournal(page)
    await makeDraft(page, memo)
    await openDraft(page, memo)
    writes.start()
    await shown(page, 'entry-memo').fill(`${memo} saved`)
    await shown(page, 'entry-save-draft').click()
    await writes.arrived()
    await shown(page, 'entry-memo').fill(`${memo} typed after the save`)
    await shown(page, 'entry-back').click()
    await expect(page.getByTestId('discard-dialog')).toBeVisible()
    await writes.accept()
})

test('a line removed while a save is held leaves no blank row after the save', async ({ page }) => {
    const memo = uniqueName('Remove during save')
    const writes = await holdWrites(page)
    await openJournal(page)
    await makeDraft(page, memo)
    await openDraft(page, memo)
    await shown(page, 'entry-add-line').click()
    await fillLine(page, 2, { account: ACCOUNTS.checking, debit: '$1.00' })
    writes.start()
    await shown(page, 'entry-memo').fill(`${memo} saved`)
    await shown(page, 'entry-save-draft').click()
    await writes.arrived()
    await removeLine(page, 2)
    await expect(lineRows(page)).toHaveCount(2)
    await writes.accept()
    await expect(shown(page, 'entry-save-draft')).toBeEnabled()
    await expect(lineRows(page)).toHaveCount(2)
})

// A move of the app away from a changed form asks first, so no page can open over it without a question. The change
// of the layout is what can draw the form anew
test('what was typed in a new entry stays when the layout changes and when a move is refused', async ({
    page,
}) => {
    const memo = uniqueName('Kept text')
    await openJournal(page)
    await openNewEntry(page)
    await shown(page, 'entry-memo').fill(memo)
    await fillLine(page, 0, { account: ACCOUNTS.checking, debit: '$7.00' })
    const wide = page.viewportSize()
    await page.setViewportSize(PHONE)
    await expect(shown(page, 'entry-memo')).toHaveValue(memo)
    if (wide) await page.setViewportSize(wide)
    await expect(shown(page, 'entry-memo')).toHaveValue(memo)
    await shown(page, 'books-nav-accounts').click()
    await page.getByRole('button', { name: 'Keep editing' }).click()
    await expect(shown(page, 'entry-memo')).toHaveValue(memo)
    await expect(shown(page, 'entry-line-debit-0')).toHaveValue('$7.00')
})

/** In the same page, with no load of the app: what the app holds in memory stays. */
async function signInAgain(
    page: Page,
    email: string,
    password: string,
    signedOut?: () => Promise<void>
) {
    await signOut(page)
    await signedOut?.()
    await signInWith(page, email, password)
    await expect(appShell(page)).toBeVisible()
    await navigateToPackage(page, 'books')
    await shown(page, 'books-nav-entries').click()
    await expect(shown(page, 'entries-screen')).toBeVisible()
}

test('another person who signs in sees nothing of what was typed', async ({ page }) => {
    const memo = uniqueName('Private text')
    // The first book, which both people of the seed read
    await openBooks(page)
    await showList(page)
    await openNewEntry(page)
    await shown(page, 'entry-memo').fill(memo)
    await signInAgain(page, TEST_COLLABORATOR_EMAIL, TEST_COLLABORATOR_PASSWORD)
    await expect(page.getByText(memo)).toHaveCount(0)
    await signInAgain(page, TEST_USER_EMAIL, TEST_USER_PASSWORD)
    await openNewEntry(page)
    await expect(shown(page, 'entry-memo')).toHaveValue('')
})

// The form copies typed text to the kept forms 400 ms after a key. The clock of the page stands, so the delay does not
// end before the sign-out
test('a sign-out before the delayed copy of the text leaves nothing', async ({ page }) => {
    const memo = uniqueName('Private in the delay')
    await page.clock.install()
    await openBooks(page)
    await showList(page)
    await openNewEntry(page)
    await page.clock.pauseAt(Date.now() + 60_000)
    await shown(page, 'entry-memo').fill(memo)
    // The sign-in needs timers, so the clock goes on, and with it the copy
    await signInAgain(page, TEST_COLLABORATOR_EMAIL, TEST_COLLABORATOR_PASSWORD, () =>
        page.clock.resume()
    )
    await openNewEntry(page)
    await expect(shown(page, 'entry-memo')).toHaveValue('')
})

// The save fails at the sign-out, and its failure must not write the text again
test('a save on its way at the sign-out leaves nothing for the next person', async ({ page }) => {
    const memo = uniqueName('Private in flight')
    const writes = await holdWrites(page)
    await openBooks(page)
    await showList(page)
    await openNewEntry(page)
    await shown(page, 'entry-memo').fill(memo)
    writes.start()
    await shown(page, 'entry-save-draft').click()
    await writes.arrived()
    writes.stop()
    await signInAgain(page, TEST_COLLABORATOR_EMAIL, TEST_COLLABORATOR_PASSWORD)
    await openNewEntry(page)
    await expect(shown(page, 'entry-memo')).toHaveValue('')
})

test('a saved draft does not come back in the next new entry', async ({ page }) => {
    const memo = uniqueName('Saved and gone')
    await openJournal(page)
    await fillEntry(page, memo)
    await saveDraft(page)
    await backToList(page)
    await openNewEntry(page)
    await expect(shown(page, 'entry-memo')).toHaveValue('')
})

test('Post & new, then back while the post is held: the list stays', async ({ page }) => {
    const memo = uniqueName('Back mid post')
    const writes = await holdWrites(page, { call: 'books.postEntry' })
    await openJournal(page)
    await makeDraft(page, memo)
    await openDraft(page, memo)
    writes.start()
    await page.getByTestId('entry-post-new').click()
    await writes.arrived()
    await shown(page, 'entry-back').click()
    await expect(shown(page, 'entries-screen')).toBeVisible()
    await writes.accept()
    const id = await findItem(page, memo)
    await expect(shown(page, `entries-status-${id}`)).toHaveText('Posted')
    await expect(shown(page, 'entries-screen')).toBeVisible()
})
