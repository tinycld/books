import { and, eq } from '@tanstack/db'
import { log } from '@tinycld/core/lib/logger'
import { useStore } from '@tinycld/core/lib/pocketbase'
import { recoverLiveQueries } from '@tinycld/core/lib/recover-live-queries'
import { useMyLiveQuery } from '@tinycld/core/lib/use-my-live-query'
import { materialize } from 'pbtsdb'
import { useState } from 'react'
import { bookActions } from '../lib/book-forms'

// Every book the user reads, with the user's own level in each, to show the actions per
// book. The section spans books, so this read is not filed under one.
function useBooksWithAccess() {
    const [booksCollection, accessCollection] = useStore('books_books', 'books_access')
    const read = useMyLiveQuery(
        (query, { userId }) =>
            query
                .from({ book: booksCollection })
                .orderBy(({ book }) => book.sort, 'asc')
                .orderBy(({ book }) => book.created, 'asc')
                .select(({ book }) => ({
                    id: book.id,
                    slug: book.slug,
                    name: book.name,
                    archived: book.archived,
                    default_level: book.default_level,
                    access: materialize(
                        query
                            .from({ access: accessCollection })
                            .where(({ access }) =>
                                and(eq(access.book, book.id), eq(access.user, userId))
                            )
                            .select(({ access }) => ({
                                is_admin: access.is_admin,
                                is_books_admin: access.is_books_admin,
                            }))
                            .findOne()
                    ),
                })),
        { queryKey: ['books.books-section'] }
    )
    return { ...read, booksCollection, accessCollection }
}

type SectionBook = NonNullable<ReturnType<typeof useBooksWithAccess>['data']>[number]

// Which dialog of the section is open, and on which book. No other component reads it.
export type DialogBook = Pick<SectionBook, 'id' | 'slug' | 'name' | 'archived'>
export type BookAction = 'rename' | 'archive' | 'delete'
export type BookDialog = { kind: 'new' } | { kind: BookAction; book: DialogBook } | null

export function useBooksSection() {
    const { data, isReady, isError, collection, booksCollection, accessCollection } =
        useBooksWithAccess()
    const [dialog, setDialog] = useState<BookDialog>(null)

    const books = data ?? []
    // is_books_admin is the same in every book's row of the user.
    const isBooksAdmin = books.some(book => book.access?.is_books_admin === true)
    const rows = books.map(book => ({
        id: book.id,
        slug: book.slug,
        name: book.name,
        archived: book.archived,
        default_level: book.default_level,
        actions: bookActions({
            isBooksAdmin,
            isAdminOfBook: book.access?.is_admin === true,
            bookCount: books.length,
        }),
    }))
    const canManage = rows.some(row => row.actions.canManageMembers)

    const retry = () => {
        void recoverLiveQueries({
            queries: [collection],
            sources: [booksCollection, accessCollection],
            onError: error => log.error('books.books', error),
        })
    }

    return {
        rows,
        // Every book the user reads has the user's access row (both read rules need it), so
        // the gate waits for all of them rather than showing the admin note for a moment.
        isReady: isReady && books.every(book => book.access !== undefined),
        isError,
        retry,
        canCreate: isBooksAdmin,
        canManage,
        dialog,
        openNew: () => setDialog({ kind: 'new' }),
        open: (kind: BookAction, book: DialogBook) => setDialog({ kind, book }),
        close: () => setDialog(null),
    }
}

export type BookRow = ReturnType<typeof useBooksSection>['rows'][number]
