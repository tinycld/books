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
])

export const unguardedCollections = {
    'books/book_access': 'The rules refuse each user. Only server code writes it.',
}

const fixed = (field: string) => reject('field_fixed', 'This field cannot change.', { field })

// A row stays in its book. The update rule only asks for the right in the old and the new book
hooks.before('books/book_members', 'update', ({ record, old }) => {
    if (record.book !== old.book) throw fixed('book')
    if (record.user !== old.user) throw fixed('user')
})

hooks.before('books/close_overrides', 'update', ({ record, old }) => {
    if (record.book !== old.book) throw fixed('book')
    if (record.user !== old.user) throw fixed('user')
    if (record.reason !== old.reason) throw fixed('reason')
})

// The log names the person who gave the override. No client writes the field
hooks.before('books/close_overrides', 'create', ({ record, user, authority }) => {
    if (authority === 'user' && user !== null) record.granted_by = user.id
})
