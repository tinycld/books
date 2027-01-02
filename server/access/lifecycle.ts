// A book gets its settings and sequences when the server makes it, and only an empty book that is not the last one goes.
// Each function runs in one transaction, and the server runs one write transaction at a time: of two calls, the second
// sees what the first did

import { hooks, newId, type RpcContext, reject, type Tx } from 'ferrobase:server'
import { isUsableSlug } from '@tinycld/books/shared/book-slug'
import {
    BOOK_ID_TAKEN,
    BOOK_NAME_REQUIRED,
    BOOK_NOT_EMPTY,
    COPY_SOURCE_MISSING,
    LAST_BOOK,
    SLUG_FIXED,
    SLUG_NOT_USABLE,
} from '@tinycld/books/shared/messages'
import { auditEvent, viaOf } from '@tinycld/core/server/audit'
import { type CopyKind, copyBook } from './copy'
import { requireBook, requireBooksAdmin } from './level'
import { RECORDS_OF_A_BOOK, ROWS_OF_A_BOOK } from './of-a-book'
import { FRESH_SEQUENCES } from './sequences'

interface BookValues {
    id: string
    name: string
    slug: string
    default_level: 'none' | 'read_only' | 'bookkeeper'
    created_by?: string
    create_request?: string
}

/** What a copy takes from the settings of its source. */
interface CopiedSettings {
    currency: string
    fiscal_year_start_month: number
}

// `required` of the schema permits a text of blanks
function requireName(name: string) {
    if (name.trim() === '') throw reject('book_name', BOOK_NAME_REQUIRED, { field: 'name' })
}

hooks.before('books/books', 'create', ({ record }) => {
    requireName(record.name)
    if (!isUsableSlug(record.slug)) {
        throw reject('book_slug', SLUG_NOT_USABLE, { field: 'slug' })
    }
})

// The slug is the first part of each address of the book
hooks.before('books/books', 'update', ({ record, old }) => {
    requireName(record.name)
    if (record.slug !== old.slug) throw reject('book_slug_fixed', SLUG_FIXED, { field: 'slug' })
})

/** The place of a new book in the list: the last one. */
async function nextSort(db: Tx) {
    const [found] = await db.aggregate('books/books', {
        measures: [{ fn: 'max', field: 'sort', as: 'sort' }],
    })
    const highest = found?.values.sort
    return typeof highest === 'number' ? highest + 1 : 0
}

async function startBook(db: Tx, book: BookValues, settings?: CopiedSettings) {
    await db.create('books/books', { ...book, sort: await nextSort(db) })
    await db.create('books/settings', { id: newId(), book: book.id, ...settings })
    await db.batch(
        Object.entries(FRESH_SEQUENCES).map(([doc_type, fresh]) => ({
            create: 'books/doc_sequences' as const,
            record: { id: newId(), book: book.id, doc_type, ...fresh },
        }))
    )
}

/**
 * The first book of an installation, when there is none. A new installation has no name of a business yet. Each member
 * of the package is its bookkeeper.
 */
export async function ensureFirstBook(db: Tx) {
    const there = await db.find('books/books', { fields: ['slug'], limit: 1 })
    if (there.length > 0) return
    await startBook(db, { id: newId(), name: 'Books', slug: 'main', default_level: 'bookkeeper' })
}

export interface NewBook {
    id: string
    name: string
    slug: string
    defaultLevel: BookValues['default_level']
    copyFrom?: string
    copyKinds: readonly CopyKind[]
}

async function copiedSettings(db: Tx, from: string): Promise<CopiedSettings> {
    const [found] = await db.find('books/settings', {
        where: { book: { _eq: from } },
        fields: ['currency', 'fiscal_year_start_month'],
        limit: 1,
    })
    if (found === undefined) {
        throw reject('book_copy_source', COPY_SOURCE_MISSING, { field: 'copyFrom' })
    }
    return {
        currency: found.currency,
        fiscal_year_start_month: found.fiscal_year_start_month,
    }
}

/** What a call of `createBook` asked for, as one text. The order of the copied kinds says nothing. */
const requestOf = ({ name, slug, defaultLevel, copyFrom, copyKinds }: NewBook) =>
    JSON.stringify([name, slug, defaultLevel, copyFrom || null, [...new Set(copyKinds)].sort()])

/**
 * The client gives the id, so a second call after a lost answer finds the book and gives the same answer. It is
 * compared with the first call, and not with the book: an admin can change the book between the two.
 */
export async function makeBook(
    db: Tx,
    { user, session }: Pick<RpcContext, 'user' | 'session'>,
    book: NewBook
) {
    await requireBooksAdmin({ user, admin: { db } })
    const { id, name, slug, defaultLevel, copyFrom, copyKinds } = book
    const request = requestOf(book)
    const there = await db.get('books/books', id, { fields: ['created_by', 'create_request'] })
    if (there !== null) {
        if (there.created_by === user.id && there.create_request === request) return { id }
        throw reject('book_id_taken', BOOK_ID_TAKEN)
    }
    const settings = copyFrom ? await copiedSettings(db, copyFrom) : undefined
    // The right to read the source as it is now: the copy reads its rows with full authority
    if (copyFrom) await requireBook({ user, admin: { db } }, copyFrom, 'read')
    const values = {
        id,
        name,
        slug,
        default_level: defaultLevel,
        created_by: user.id,
        create_request: request,
    }
    await startBook(db, values, settings)
    if (copyFrom) {
        const counts = await copyBook(db, copyFrom, id, copyKinds)
        // The one entry for the rows that came with no entry of their own
        if (Object.values(counts).some(count => count > 0)) {
            await auditEvent(db, {
                key: null,
                verb: 'books.rows_copied',
                resourceType: 'books/books',
                resourceId: id,
                label: name,
                actor: user.id,
                via: viaOf(session),
                metadata: { book: id, from: copyFrom, ...counts },
            })
        }
    }
    return { id }
}

export async function removeBook(
    db: Tx,
    { user, session }: Pick<RpcContext, 'user' | 'session'>,
    id: string
) {
    await requireBooksAdmin({ user, admin: { db } })
    const book = await db.get('books/books', id, { fields: ['name'] })
    // A second call, after a lost answer: the book is gone, which is what the caller asked for
    if (book === null) return
    const [all] = await db.aggregate('books/books', {
        measures: [{ fn: 'count', as: 'count' }],
    })
    // A count that is not there refuses too
    if (!(Number(all?.values.count) > 1)) throw reject('book_last', LAST_BOOK)
    for (const hasRecords of Object.values(RECORDS_OF_A_BOOK)) {
        if (await hasRecords(db, id)) throw reject('book_not_empty', BOOK_NOT_EMPTY)
    }
    // The log entry names how many of these rows went
    const countOf = async (
        collection: 'books/book_members' | 'books/close_overrides' | 'books/accounts'
    ) => {
        const [found] = await db.aggregate(collection, {
            where: { book: { _eq: id } },
            measures: [{ fn: 'count', as: 'count' }],
        })
        return Number(found?.values.count ?? 0)
    }
    const members = await countOf('books/book_members')
    const overrides = await countOf('books/close_overrides')
    const accounts = await countOf('books/accounts')
    for (const deleteRows of Object.values(ROWS_OF_A_BOOK)) await deleteRows(db, id)
    await db.delete('books/books', id)
    // The one entry for the rows that went with no entry of their own
    await auditEvent(db, {
        key: null,
        verb: 'books.rows_removed',
        resourceType: 'books/books',
        resourceId: id,
        label: book.name,
        actor: user.id,
        via: viaOf(session),
        metadata: { book: id, members, overrides, accounts },
    })
}
