// A book gets its settings and sequences when the server makes it, and only an empty book that is not the last one goes.
// Each function runs in one transaction, and the server runs one write transaction at a time: of two calls, the second
// sees what the first did

import { hooks, newId, reject, type Tx, type User } from 'ferrobase:server'
import { isUsableSlug } from '@tinycld/books/shared/book-slug'
import {
    BOOK_ID_TAKEN,
    BOOK_NOT_EMPTY,
    COPY_SOURCE_MISSING,
    LAST_BOOK,
    SLUG_FIXED,
    SLUG_NOT_USABLE,
} from '@tinycld/books/shared/messages'
import { type CopyKind, copyBook } from './copy'
import { noAccess, requireBooksAdmin } from './level'
import { FRESH_SEQUENCES } from './sequences'

interface BookValues {
    id: string
    name: string
    slug: string
    default_level: 'none' | 'read_only' | 'bookkeeper'
    created_by?: string
}

/** What a copy takes from the settings of its source. */
interface CopiedSettings {
    currency: string
    fiscal_year_start_month: number
}

hooks.before('books/books', 'create', ({ record }) => {
    if (!isUsableSlug(record.slug)) {
        throw reject('book_slug', SLUG_NOT_USABLE, { field: 'slug' })
    }
})

// The slug is the first part of each address of the book
hooks.before('books/books', 'update', ({ record, old }) => {
    if (record.slug !== old.slug) throw reject('book_slug_fixed', SLUG_FIXED, { field: 'slug' })
})

async function startBook(db: Tx, book: BookValues, settings?: CopiedSettings) {
    await db.create('books/books', book)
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

/** The client gives the id, so a second call after a lost answer finds the book and gives the same answer. */
export async function makeBook(db: Tx, user: Pick<User, 'id'>, book: NewBook) {
    await requireBooksAdmin({ user, admin: { db } })
    const { id, name, slug, defaultLevel, copyFrom, copyKinds } = book
    const there = await db.get('books/books', id, { fields: ['name', 'slug', 'created_by'] })
    if (there !== null) {
        if (there.created_by === user.id && there.name === name && there.slug === slug) {
            return { id }
        }
        throw reject('book_id_taken', BOOK_ID_TAKEN)
    }
    const settings = copyFrom ? await copiedSettings(db, copyFrom) : undefined
    const values = { id, name, slug, default_level: defaultLevel, created_by: user.id }
    await startBook(db, values, settings)
    if (copyFrom) await copyBook(db, copyFrom, id, copyKinds)
    return { id }
}

/** Whether the book has a record of one kind, with one static `EXISTS`. */
type HasRecords = (db: Tx, book: string) => Promise<boolean>

// Each area adds its collections of records here. The settings, the sequences, the members and the overrides go with the
// book
const RECORDS_OF_A_BOOK: readonly HasRecords[] = []

export async function removeBook(db: Tx, user: Pick<User, 'id'>, id: string) {
    await requireBooksAdmin({ user, admin: { db } })
    if ((await db.get('books/books', id, { fields: ['slug'] })) === null) throw noAccess()
    const [all] = await db.aggregate('books/books', {
        measures: [{ fn: 'count', as: 'count' }],
    })
    if (Number(all?.values.count) <= 1) throw reject('book_last', LAST_BOOK)
    for (const hasRecords of RECORDS_OF_A_BOOK) {
        if (await hasRecords(db, id)) throw reject('book_not_empty', BOOK_NOT_EMPTY)
    }
    await db.delete('books/books', id)
}
