import { and, eq } from '@tanstack/db'
import { useStore } from '@tinycld/core/lib/pocketbase'
import { useMyLiveQuery } from '@tinycld/core/lib/use-my-live-query'
import { materialize } from 'pbtsdb'
import { accessFromRow, capForArchived } from '../lib/access'

// The ids of the books the user can write in: the user's own level in each book they read,
// capped when the book is archived. The book switcher reads it so that it opens a write page
// only in a book where the user can write, with no request at the switch. The read spans
// books, so it is not filed under one; it runs only while the switcher shows.
export function useWritableBooks(isEnabled: boolean): ReadonlySet<string> {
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
                              .select(({ access }) => ({ level: access.level }))
                              .findOne()
                      ),
                  }))
                : null,
        { queryKey: ['books.writable-books', isEnabled] }
    )
    const writable = (data ?? []).filter(
        book => capForArchived(accessFromRow(book.access, isReady), book.archived === true).canWrite
    )
    return new Set(writable.map(book => book.id))
}
