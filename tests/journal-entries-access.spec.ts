// The screens of the journal for a person who cannot write, and for one whose level changes while a form is open
import { expect, loginAs, navigateToPackage, test } from '@tinycld/core/e2e-helpers'
import {
    accessRow,
    bookToMake,
    createBook,
    openBooks,
    openSettingsSection,
    SECOND_BOOK,
    shown,
    switchToBook,
    toggleArchive,
} from './helpers/book'
import {
    findItem,
    listItems,
    makePosted,
    openJournal,
    openNewEntry,
    showList,
    uniqueName,
} from './helpers/journal'

type Page = Parameters<typeof openBooks>[0]

/** The role of a person in the shown book */
async function setRole(page: Page, userId: string, role: 'read_only' | 'bookkeeper') {
    const picker = `books-settings-access-book-role-${userId}`
    await shown(page, picker).click()
    await page.getByTestId(`${picker}-${role}`).click()
    const label = role === 'bookkeeper' ? 'Bookkeeper' : 'Read-only'
    await expect(shown(page, `books-settings-access-chip-${userId}`)).toHaveText(label)
}

/** The posted entry shows, and nothing on it or on the list writes */
async function expectReadsOnly(page: Page, memo: string) {
    await expect(page.getByTestId('entries-new')).toHaveCount(0)
    await findItem(page, memo)
    await listItems(page, memo).click()
    await expect(shown(page, 'entry-read-only')).toContainText(memo)
    for (const action of ['entry-edit', 'entry-void', 'entry-reverse', 'entry-more']) {
        await expect(page.getByTestId(action)).toHaveCount(0)
    }
}

test('a level that is lost while a form is open takes the form, and gives it back with its text', async ({
    page,
    browser,
    newMember,
}) => {
    const member = await newMember()
    const posted = uniqueName('For a reader')
    await openJournal(page)
    await makePosted(page, posted)
    await openSettingsSection(page, 'access')
    const { userId } = await accessRow(page, member.email)
    await setRole(page, userId, 'bookkeeper')

    const context = await browser.newContext()
    const theirs = await context.newPage()
    await loginAs(theirs, member.email, member.password)
    await navigateToPackage(theirs, 'books')
    await switchToBook(theirs, SECOND_BOOK.slug)
    await showList(theirs)
    await openNewEntry(theirs)
    const typed = uniqueName('Typed before the loss')
    await shown(theirs, 'entry-memo').fill(typed)

    await setRole(page, userId, 'read_only')
    await expect(shown(theirs, 'entry-no-access')).toBeVisible()
    await expect(theirs.getByTestId('entry-memo')).toHaveCount(0)

    await setRole(page, userId, 'bookkeeper')
    // The form mounts again, so the text comes from the store
    await expect(shown(theirs, 'entry-memo')).toHaveValue(typed)

    await setRole(page, userId, 'read_only')
    await expect(shown(theirs, 'entry-no-access')).toBeVisible()
    await shown(theirs, 'books-nav-entries').click()
    await expectReadsOnly(theirs, posted)
    await context.close()
})

test('a guest with the role to read sees the journal and cannot write', async ({
    page,
    browser,
    newMember,
}) => {
    const guest = await newMember('guest')
    const posted = uniqueName('For a guest')
    await openJournal(page)
    await makePosted(page, posted)
    await openSettingsSection(page, 'access')
    const { userId } = await accessRow(page, guest.email)
    const role = `books-settings-access-book-role-${userId}`
    await shown(page, role).click()
    await page.getByTestId(`${role}-read_only`).click()
    await expect(shown(page, `books-settings-access-chip-${userId}`)).toHaveText('Read-only')

    const context = await browser.newContext()
    const theirs = await context.newPage()
    await loginAs(theirs, guest.email, guest.password)
    await navigateToPackage(theirs, 'books')
    await showList(theirs)
    await expectReadsOnly(theirs, posted)
    await context.close()
})

test('an archived book offers no new entry', async ({ page }) => {
    const book = bookToMake('Journal')
    await openBooks(page)
    await openSettingsSection(page, 'books')
    await createBook(page, book)
    await openSettingsSection(page, 'books')
    await toggleArchive(page, book.slug)
    await expect(shown(page, `books-book-archived-${book.slug}`)).toBeVisible()
    await showList(page)
    await expect(shown(page, 'entries-empty')).toContainText(
        'Journal entries appear here once a bookkeeper creates them.'
    )
    await expect(page.getByTestId('entries-new')).toHaveCount(0)
    // The other tests of the worker count the books that are not archived
})
