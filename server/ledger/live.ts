// The live check of a write of the ledger. It comes before the other `before` hooks of an account

import { hooks, reject } from 'ferrobase:server'
import { requireBook } from '../access/level'
import { writerOf } from '../access/live'

type Write = Parameters<typeof writerOf>[0] & { readonly record: { readonly book: string } }

// The rules read `book_access`, which follows a change of a role only after its commit (G135)
const asWriter = async (write: Write) => {
    if (write.authority !== 'user') return
    await requireBook(writerOf(write), write.record.book, 'write')
}

hooks.before('books/accounts', 'create', asWriter)
hooks.before('books/accounts', 'update', asWriter)
hooks.before('books/accounts', 'delete', asWriter)

// The update rule asks for the right in the old and the new book, and an account stays in its book
hooks.before('books/accounts', 'update', ({ record, old }) => {
    if (record.book !== old.book) {
        throw reject('field_fixed', 'This field cannot change.', { field: 'book' })
    }
})
