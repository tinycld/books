// A member with no book: the owner deletes the one book that is open to each member, on a server of this test
import { expect, loginAs, navigateToPackage, newMemberOf, test } from '@tinycld/core/e2e-helpers'
import { deleteBook, MAIN_BOOK, openSettingsSection, shown } from './helpers/book'

test('a user with no book sees how to get access', async ({ page, browser, startSecondServer }) => {
    const server = await startSecondServer()
    const member = await newMemberOf(server)
    const at = `${server.url}/a/settings`

    await loginAs(page, 'user@tinycld.org', 'TestUser1234!', { startAt: at })
    await navigateToPackage(page, 'books')
    await openSettingsSection(page, 'books')
    await deleteBook(page, MAIN_BOOK)

    const context = await browser.newContext()
    const theirs = await context.newPage()
    await loginAs(theirs, member.email, member.password, { startAt: at })
    await navigateToPackage(theirs, 'books')
    await expect(shown(theirs, 'books-no-books')).toContainText(
        'You cannot open any book. Ask a Books admin for access.'
    )
    // No book, so no sidebar of a book and no way to its reports
    await expect(theirs.getByTestId('books-nav-reports')).toHaveCount(0)
    await context.close()
})
