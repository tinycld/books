import { newId } from '@ferrobase/client'
import { type Client, rows, type TestServer } from '@tinycld/core/server-test-helpers'

const ACCESS = 'books/book_access'

/**
 * Writes, with no hook, the row of the access that gives the most: the state before the rows follow a lost right. With
 * it the rules pass, so the check of the membership decides. `owner` reads each row.
 */
export async function staleAccess(server: TestServer, owner: Client, user: string, book: string) {
    const row = {
        level: 'admin',
        can_write: true,
        is_admin: true,
        is_books_admin: true,
        source: 'member',
    }
    const found = (await rows(owner, ACCESS)).find(each => each.user === user && each.book === book)
    if (found) await server.records.update(ACCESS, String(found.id), row)
    else await server.records.create(ACCESS, { id: newId(), user, book, ...row })
}
