import type { BatchOperation, Tx } from 'ferrobase:server'
import type { AccessLevel } from '@tinycld/books/shared/access-level'
import { type PackageAccessDb, packageAccessOf } from '@tinycld/core/server/pkgaccess'
import { type AccessValues, accessValues, type Person } from './level'

// Full authority, with no guard and no hook of `book_access`: each row is derived from rows that were validated
// (`books`, `book_members`, `admins`, `users`, `core/org_pkg_access`). No client writes the collection.

/** The values of one `_in`. */
const VALUES = 100
/** The most rows of `book_access` that one part of users can have. */
const ROWS = 5_000
const PAGE = 1_000

export interface Scope {
    readonly users?: readonly string[]
    readonly books?: readonly string[]
}

interface Book {
    id: string
    default_level: 'none' | 'read_only' | 'bookkeeper'
    archived?: boolean | null
}

interface Account {
    id: string
    role?: string
    disabled?: boolean
}

const parts = <T>(values: readonly T[], size: number): T[][] =>
    Array.from({ length: Math.ceil(values.length / size) }, (_, part) =>
        values.slice(part * size, (part + 1) * size)
    )

/** The rows of one read for each part, one read after the other. */
async function inParts<T>(
    values: readonly string[][],
    read: (part: string[]) => Promise<readonly T[]>
) {
    const all: T[] = []
    for (const part of values) all.push(...(await read(part)))
    return all
}

/** Each page of a collection in the order of the ids. */
async function everyRow<T extends { id: string }>(page: (after: string) => Promise<T[]>) {
    const all: T[] = []
    for (let after = ''; ; ) {
        const found = await page(after)
        all.push(...found)
        const last = found.at(-1)
        if (last === undefined || found.length < PAGE) return all
        after = last.id
    }
}

async function booksOf(db: Tx, ids: readonly string[] | undefined): Promise<Book[]> {
    const fields = ['default_level', 'archived'] as const
    if (ids === undefined) {
        return everyRow<Book>(after =>
            db.find('books/books', {
                where: { id: { _gt: after } },
                orderBy: [{ field: 'id', direction: 'asc' }],
                fields,
                limit: PAGE,
            })
        )
    }
    const found: Book[] = []
    // A book two times in the list would give its rows two times, and the second pass deletes a row that must stay
    for (const some of parts([...new Set(ids)], VALUES)) {
        const rows = await db.find('books/books', {
            where: { id: { _in: some } },
            fields,
            limit: VALUES,
        })
        found.push(...rows)
    }
    return found
}

async function accountsOf(db: Tx, ids: readonly string[] | undefined): Promise<Account[]> {
    const fields = ['role', 'disabled'] as const
    if (ids === undefined) {
        return everyRow<Account>(after =>
            db.find('users', {
                where: { id: { _gt: after } },
                orderBy: [{ field: 'id', direction: 'asc' }],
                fields,
                limit: PAGE,
            })
        )
    }
    const found: Account[] = []
    for (const some of parts([...new Set(ids)], VALUES)) {
        const rows = await db.find('users', {
            where: { id: { _in: some } },
            fields,
            limit: VALUES,
        })
        found.push(...rows)
    }
    return found
}

const keyOf = (row: { user: string; book: string }) => `${row.user} ${row.book}`

const differs = (old: AccessValues, now: AccessValues) =>
    old.level !== now.level ||
    old.can_write !== now.can_write ||
    old.is_admin !== now.is_admin ||
    old.is_books_admin !== now.is_books_admin ||
    old.source !== now.source

/**
 * The facts of some users, each read one time. The rows of the books are read in parts of one `_in`: a pair of user and
 * book has one row, so a part has at most `ROWS` rows and no read is cut.
 */
async function factsOf(db: Tx, accounts: readonly Account[], books: readonly Book[]) {
    const users = { _in: accounts.map(account => account.id) }
    const bookParts = parts(
        books.map(book => book.id),
        VALUES
    )
    const admins = await db.find('books/admins', {
        where: { user: users },
        fields: ['user'],
        limit: VALUES,
    })
    const levels = await db.find('core/org_pkg_access', {
        where: { user: users, pkg: { _eq: 'books' } },
        fields: ['user', 'access'],
        limit: PAGE,
    })
    const members = await inParts(bookParts, some =>
        db.find('books/book_members', {
            where: { user: users, book: { _in: some } },
            fields: ['user', 'book', 'role'],
            limit: ROWS,
        })
    )
    const rows = await inParts(bookParts, some =>
        db.find('books/book_access', {
            where: { user: users, book: { _in: some } },
            fields: ['user', 'book', 'level', 'can_write', 'is_admin', 'is_books_admin', 'source'],
            limit: ROWS,
        })
    )
    return { admins, levels, members, rows }
}

type Facts = Awaited<ReturnType<typeof factsOf>>

/** `packageAccessOf` with the rows that are read already. */
function readRows(account: Account, facts: Facts): PackageAccessDb {
    return {
        get: async () => account,
        find: async () => facts.levels.filter(level => level.user === account.id),
    }
}

/** The rows that these users must have in these books, by `keyOf`. */
async function wantedRows(accounts: readonly Account[], books: readonly Book[], facts: Facts) {
    const admins = new Set(facts.admins.map(admin => admin.user))
    const roles = new Map<string, AccessLevel>(facts.members.map(row => [keyOf(row), row.role]))
    const wanted = new Map<string, AccessValues & { user: string; book: string }>()
    for (const account of accounts) {
        const { id: user } = account
        const person: Person = {
            role: account.role ?? '',
            disabled: account.disabled !== false,
            packageAccess: await packageAccessOf(readRows(account, facts), { id: user }, 'books'),
            isBooksAdmin: admins.has(user),
        }
        for (const { id: book, default_level, archived } of books) {
            const values = accessValues(
                person,
                { defaultLevel: default_level, isArchived: archived === true },
                roles.get(keyOf({ user, book })) ?? null
            )
            if (values !== null) wanted.set(keyOf({ user, book }), { user, book, ...values })
        }
    }
    return wanted
}

async function rebuildPart(db: Tx, accounts: readonly Account[], books: readonly Book[]) {
    const facts = await factsOf(db, accounts, books)
    const wanted = await wantedRows(accounts, books, facts)
    const writes: BatchOperation[] = []
    for (const row of facts.rows) {
        const now = wanted.get(keyOf(row))
        wanted.delete(keyOf(row))
        if (now === undefined) writes.push({ delete: 'books/book_access', id: row.id })
        else if (differs(row, now)) {
            writes.push({ update: 'books/book_access', id: row.id, set: now })
        }
    }
    for (const record of wanted.values()) {
        writes.push({ create: 'books/book_access', record })
    }
    if (writes.length > 0) await db.batch(writes)
    return writes.length
}

/**
 * Writes the rows of `book_access` for these users in these books. `undefined` is all of them. Changes only rows that
 * differ, and gives their number.
 */
export async function rebuildAccess(db: Tx, scope: Scope): Promise<number> {
    const books = await booksOf(db, scope.books)
    if (books.length === 0) return 0
    const accounts = await accountsOf(db, scope.users)
    const size = Math.max(1, Math.min(VALUES, Math.floor(ROWS / books.length)))
    let changed = 0
    for (const some of parts(accounts, size)) changed += await rebuildPart(db, some, books)
    return changed
}
