import {
    and,
    bool,
    collection,
    enumOf,
    eq,
    exists,
    inList,
    or,
    type RuleExpr,
    relation,
    user,
} from '@ferrobase/client/schema'
import { LEVEL_SOURCES } from '../shared/access-level'
import { mayReadPackage } from './package-level'

// A person with the level `none` in Books reads nothing of it. Each read rule has this term, also where the rows of
// `book_access` did not follow the level yet. A write rule needs none: the guard of the package refuses the write
const inBooks = (rule: RuleExpr) => and(rule, mayReadPackage('books'))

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
            inBooks(
                or(
                    eq(row.user, user.id),
                    exists(book_access, a =>
                        and(eq(a.user, user.id), eq(a.book, row.book), eq(a.is_admin, true))
                    )
                )
            ),
    },
})

/** A field of the row that holds the id of a book. */
type BookRef = Parameters<typeof eq>[1]
type BookRow = { book: BookRef }

const hasAccess = (book: BookRef) =>
    exists(book_access, a => and(eq(a.user, user.id), eq(a.book, book)))

// The rules of the reads
export const mayReadBook = (row: { id: BookRef }) => inBooks(hasAccess(row.id))
export const mayRead = (row: BookRow) => inBooks(hasAccess(row.book))
export const mayReadAsAdmin = (row: BookRow) => inBooks(mayAdmin(row))
// The share of a guest is the own membership, which the guard of the package reads with the rights of the person
export const mayReadMembership = (row: BookRow & { user: BookRef }) =>
    inBooks(or(eq(row.user, user.id), mayAdmin(row)))
/** For a row of no book, which each person of a book reads, but no guest. */
export const mayReadWithAnyBook = () =>
    inBooks(
        and(
            inList(user.role, ['owner', 'admin', 'member']),
            exists(book_access, a => eq(a.user, user.id))
        )
    )

// The rules of the writes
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
