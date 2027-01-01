import { type ReadDb, reject, type User } from 'ferrobase:server'
import {
    type AccessInput,
    type AccessLevel,
    isBooksAdminPerson,
    type LevelSource,
    levelInBook,
    sourceOfLevel,
} from '@tinycld/books/shared/access-level'
import { packageGrantOf, requirePackageWrite } from '@tinycld/core/server/pkgaccess'
import { writesBook } from './shares'

/** What the level of a user needs and no book gives. */
export type Person = Pick<AccessInput, 'role' | 'disabled' | 'packageAccess' | 'isBooksAdmin'>
type Book = Pick<AccessInput, 'defaultLevel' | 'isArchived'>

/** The values of a row of `book_access`. */
export interface AccessValues {
    level: AccessLevel
    can_write: boolean
    is_admin: boolean
    is_books_admin: boolean
    source: LevelSource
}

/** The row of a user in a book, or null: no access. */
export function accessValues(
    person: Person,
    book: Book,
    memberRole: AccessLevel | null
): AccessValues | null {
    const input = { ...person, ...book, memberRole }
    const level = levelInBook(input)
    if (level === null) return null
    return {
        level,
        can_write: level !== 'read_only',
        // An archive takes away the writes, and not who the admins are
        is_admin: levelInBook({ ...input, isArchived: false }) === 'admin',
        is_books_admin: isBooksAdminPerson(person),
        source: sourceOfLevel(input),
    }
}

async function personOf(db: ReadDb, id: string): Promise<Person> {
    const account = await db.get('users', id, { fields: ['role', 'disabled'] })
    const admins = await db.find('books/admins', {
        where: { user: { _eq: id } },
        fields: ['user'],
        limit: 1,
    })
    return {
        role: account?.role ?? '',
        disabled: account?.disabled !== false,
        packageAccess: await packageGrantOf(db, { id }, 'books'),
        isBooksAdmin: admins.length > 0,
    }
}

/** The values from the rows of now, and not from `book_access`. */
async function liveAccess(db: ReadDb, user: string, book: string): Promise<AccessValues | null> {
    const found = await db.get('books/books', book, { fields: ['default_level', 'archived'] })
    if (found === null) return null
    const [member] = await db.find('books/book_members', {
        where: { user: { _eq: user }, book: { _eq: book } },
        fields: ['role'],
        limit: 1,
    })
    return accessValues(
        await personOf(db, user),
        { defaultLevel: found.default_level, isArchived: found.archived === true },
        member?.role ?? null
    )
}

export interface AccessContext {
    user: Pick<User, 'id'>
    admin: { db: ReadDb }
}

// A book that the user cannot read gives the same answer as a book that is not there
export const noAccess = () => reject('book_no_access', 'You do not have access to this book.')
const readOnly = () => reject('book_read_only', 'Your access to this book is read-only.')

/**
 * For each function and each write of the access tables: reads the live role and package access, and then the level.
 * It does not trust `book_access`, which follows a change of a role after its commit. Throws the refusal.
 */
export async function requireBook(
    ctx: AccessContext,
    book: string,
    need: 'read' | 'write' | 'admin',
    // The refusal for a person who reads the book and is no admin of it
    notAdmin: () => Error = noAccess
): Promise<AccessLevel> {
    const access = await liveAccess(ctx.admin.db, ctx.user.id, book)
    if (access === null) throw noAccess()
    if (need === 'admin' && !access.is_admin) throw notAdmin()
    if (need !== 'read' && !access.can_write) throw readOnly()
    return access.level
}

/**
 * For a function that writes the records of a book with full authority, so that no guard of core runs: the live level,
 * and then the rule of core for such code, with the share of the book for a guest with no level. Throws the refusal.
 */
export async function requireBookWrite(ctx: AccessContext, book: string): Promise<void> {
    await requireBook(ctx, book, 'write')
    const { db } = ctx.admin
    await requirePackageWrite({ db, reject }, ctx.user, 'books', () =>
        writesBook(db, ctx.user.id, book)
    )
}

/** For a write that is of no book, or of a book that can be archived. Throws the refusal. */
export async function requireBooksAdmin(ctx: AccessContext): Promise<void> {
    if (!isBooksAdminPerson(await personOf(ctx.admin.db, ctx.user.id))) throw noAccess()
}
