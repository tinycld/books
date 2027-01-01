import { hooks, reject } from 'ferrobase:server'
import { guardPackageWrites } from '@tinycld/core/server/pkgaccess'

// Each collection that a client writes. A user with read-only access to the package writes none
guardPackageWrites({ hooks, reject }, 'books', [
    'books/books',
    'books/book_members',
    'books/admins',
    'books/settings',
    'books/doc_sequences',
    'books/close_overrides',
    'books/accounts',
    'books/journal_entries',
    'books/customers',
    'books/vendors',
    'books/party_contacts',
    'books/products',
    'books/bundle_items',
    'books/tax_agencies',
    'books/tax_rates',
    'books/tax_rate_components',
])

const serverOnly = 'The rules refuse each user. Only server code writes it.'

export const unguardedCollections = {
    'books/book_access': serverOnly,
    // The guard of each line would be most of the time of a write, and it does not read the level in the book
    'books/journal_lines':
        'The hook of the lines asks the live rows one time for each book of a write, and not for each line.',
    'books/account_balances': serverOnly,
    'books/account_totals': serverOnly,
    'books/repair_runs': serverOnly,
}

const fixed = (field: string) => reject('field_fixed', 'This field cannot change.', { field })

// A row stays in its book. The update rule only asks for the right in the old and the new book
hooks.before('books/book_members', 'update', ({ record, old }) => {
    if (record.book !== old.book) throw fixed('book')
    if (record.user !== old.user) throw fixed('user')
})
