import {
    and,
    bool,
    collection,
    enumOf,
    eq,
    exists,
    or,
    type RuleExpr,
    relation,
    user,
} from '@ferrobase/client/schema'
import { LEVEL_SOURCES } from '../shared/access-level'

/** Only server code with full authority writes such a field. */
export const ofServer = { write: () => or() }

const accessFields = {
    user: relation('users', { required: true, onDelete: 'cascade' }),
    book: relation('books', { required: true, onDelete: 'cascade' }),
    level: enumOf(['read_only', 'bookkeeper', 'admin'], { required: true }),
    can_write: bool({ required: true, default: false }),
    is_admin: bool({ required: true, default: false }),
    // An admin of the whole package: makes books and archives them
    is_books_admin: bool({ required: true, default: false }),
    // Why the person has the level: a client cannot read each fact of another person
    source: enumOf(LEVEL_SOURCES, { required: true }),
}

// Server code writes each row. No row: no access.
// A person sees the own rows. An admin of a book sees each row of that book, for the page of the members.
export const book_access = collection({
    fields: accessFields,
    indexes: [{ fields: ['user', 'book'], unique: true }, { fields: ['book'] }],
    rules: {
        read: (row): RuleExpr =>
            or(
                eq(row.user, user.id),
                exists(book_access, a =>
                    and(eq(a.user, user.id), eq(a.book, row.book), eq(a.is_admin, true))
                )
            ),
    },
})

/** A field of the row that holds the id of a book. */
type BookRef = Parameters<typeof eq>[1]
type BookRow = { book: BookRef }

const hasAccess = (book: BookRef) =>
    exists(book_access, a => and(eq(a.user, user.id), eq(a.book, book)))

export const mayReadBook = (row: { id: BookRef }) => hasAccess(row.id)
export const mayRead = (row: BookRow) => hasAccess(row.book)
/** An archived book, a reader and a person with read-only access to the package have no row with this right. */
export const mayWrite = (row: BookRow) =>
    exists(book_access, a => and(eq(a.user, user.id), eq(a.book, row.book), eq(a.can_write, true)))
export const mayAdmin = (row: BookRow) =>
    exists(book_access, a =>
        and(eq(a.user, user.id), eq(a.book, row.book), eq(a.is_admin, true), eq(a.can_write, true))
    )
/** Also of an archived book: the one who archives a book can take it back. */
export const isBooksAdminOf = (row: { id: BookRef }) =>
    exists(book_access, a =>
        and(eq(a.user, user.id), eq(a.book, row.id), eq(a.is_books_admin, true))
    )
export const isBooksAdmin = () =>
    exists(book_access, a => and(eq(a.user, user.id), eq(a.is_books_admin, true)))
export const hasAnyBook = () => exists(book_access, a => eq(a.user, user.id))
