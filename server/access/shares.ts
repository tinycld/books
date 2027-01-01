// Who makes each write of a client, for a guest with no level in books: such a guest has only what a membership of a
// book gives. A write of a bookkeeper names the membership as its share. A write of an admin names none, so core refuses
// it. A new write that a rule permits fails `server/access.test.ts` until it is here

import type { ReadDb } from 'ferrobase:server'
import type { ShareCheck, ShareChecks } from '@tinycld/core/server/pkgaccess'

/**
 * Whether the user has a membership of the book with a role that writes: the share of a guest. It reads the row of the
 * membership, and not `book_access`, which follows it late.
 */
export async function writesBook(db: ReadDb, user: string, book: unknown): Promise<boolean> {
    // No query with an absent id: it could match another row
    if (typeof book !== 'string' || book === '') return false
    const found = await db.find('books/book_members', {
        where: {
            user: { _eq: user },
            book: { _eq: book },
            // `admin` too: a person who became a guest can have it, and writes as a bookkeeper
            role: { _in: ['bookkeeper', 'admin'] },
        },
        fields: ['role'],
        limit: 1,
    })
    return found.length > 0
}

type Operation = 'create' | 'update' | 'delete'
type Writer = 'bookkeeper' | 'admin'

const byBookkeeper = { create: 'bookkeeper', update: 'bookkeeper', delete: 'bookkeeper' } as const

/** Each collection that the guard of the package guards, with each write that a rule permits to a client. */
export const WRITES_OF: Readonly<Record<string, Partial<Record<Operation, Writer>>>> = {
    'books/books': { update: 'admin' },
    'books/book_members': { create: 'admin', update: 'admin', delete: 'admin' },
    'books/admins': { create: 'admin', update: 'admin', delete: 'admin' },
    'books/settings': { update: 'admin' },
    'books/doc_sequences': { update: 'admin' },
    'books/close_overrides': { create: 'admin', update: 'admin' },
    'books/accounts': byBookkeeper,
    'books/journal_entries': byBookkeeper,
    'books/customers': byBookkeeper,
    'books/vendors': byBookkeeper,
    'books/party_contacts': byBookkeeper,
    'books/products': byBookkeeper,
    'books/bundle_items': byBookkeeper,
    'books/tax_agencies': { delete: 'bookkeeper' },
    // No rule permits a write of a client
    'books/tax_rates': {},
    'books/tax_rate_components': {},
}

// Each row of these collections has its book in `book`
const ofItsBook: ShareCheck = (row, { user, db }) => writesBook(db, user.id, row.book)

/** For `ofShares` of the guard. */
export const SHARES: ShareChecks = Object.fromEntries(
    Object.entries(WRITES_OF).map(([address, writes]) => [
        address,
        Object.fromEntries(
            Object.entries(writes)
                .filter(([, writer]) => writer === 'bookkeeper')
                .map(([operation]) => [operation, ofItsBook])
        ),
    ])
)
