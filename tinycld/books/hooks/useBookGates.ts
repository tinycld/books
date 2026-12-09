import { and, eq } from '@tanstack/db'
import { useStore } from '@tinycld/core/lib/pocketbase'
import { useMyLiveQuery } from '@tinycld/core/lib/use-my-live-query'
import { materialize } from 'pbtsdb'
import { accessFromRow, capForArchived } from '../lib/access'
import type { BookGates } from '../lib/switch-target'

// The user's gates in each book they read: write access (the level, capped when the book is
// archived) and the admin flags the Settings sections check. The book switcher reads them
// so it opens a page only where the user can use it, with no request at the switch. The
// read spans books, so it is not filed under one; it runs only while the switcher shows.
// Until it is ready, every gate is closed (the safe side: a list opens, not a form).
export function useBookGates(isEnabled: boolean): ReadonlyMap<string, BookGates> {
    const [booksCollection, accessCollection] = useStore('books_books', 'books_access')
    const { data, isReady } = useMyLiveQuery(
        (query, { userId }) =>
            isEnabled
                ? query.from({ book: booksCollection }).select(({ book }) => ({
                      id: book.id,
                      archived: book.archived,
                      access: materialize(
                          query
                              .from({ access: accessCollection })
                              .where(({ access }) =>
                                  and(eq(access.book, book.id), eq(access.user, userId))
                              )
                              .select(({ access }) => ({
                                  level: access.level,
                                  is_admin: access.is_admin,
                                  is_books_admin: access.is_books_admin,
                              }))
                              .findOne()
                      ),
                  }))
                : null,
        { queryKey: ['books.book-gates', isEnabled] }
    )
    const entries = (data ?? []).map(book => {
        const access = capForArchived(accessFromRow(book.access, isReady), book.archived === true)
        const gates: BookGates = {
            canWrite: access.canWrite,
            isAdmin: access.isAdmin,
            isBooksAdmin: isReady && book.access?.is_books_admin === true,
            isBookAdmin: isReady && book.access?.is_admin === true,
        }
        return [book.id, gates] as const
    })
    return new Map(entries)
}
