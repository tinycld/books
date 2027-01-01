// The collections of Books that the audit log follows. No hook is registered here, so that the test can read the list

import type { AuditConfig } from '@tinycld/core/server/audit'

interface Audited extends AuditConfig {
    /** The field of a record with the id of its book, or null for a collection of no book */
    book: 'id' | 'book' | null
}

/** The metadata of an entry of the log with the id of its book. What the entry has stays. */
export const withBookIn = (metadata: unknown, book: unknown) => ({
    ...(metadata as object | null | undefined),
    book,
})

export const AUDITED = {
    // The request names the source of a copy, which a reader of the log need not know
    'books/books': { book: 'id', label: 'name', redact: ['create_request'], typeName: 'Book' },
    // A record of two ids has no name of its own
    'books/book_members': { book: 'book', label: [], typeName: 'Book member' },
    // An admin of Books is an admin of each book
    'books/admins': { book: null, label: [], typeName: 'Books admin' },
    'books/settings': {
        book: 'book',
        label: 'business_name',
        redact: ['tax_id'],
        typeName: 'Books settings',
    },
    'books/doc_sequences': { book: 'book', label: 'doc_type', typeName: 'Document numbering' },
    'books/accounts': { book: 'book', label: 'name', typeName: 'Account' },
    'books/close_overrides': { book: 'book', label: 'reason', typeName: 'Close date override' },
} satisfies Record<string, Audited>
