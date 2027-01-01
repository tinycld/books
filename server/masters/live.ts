// The live check of a write of a user in the masters. It is registered before each other `before` hook of the masters,
// so that its refusal comes first

import { type Change, hooks } from 'ferrobase:server'
import { requireBook } from '../access/level'
import { writerOf } from '../access/live'

type Write = Parameters<typeof writerOf>[0] & {
    readonly record: { readonly book: string }
    readonly old?: { readonly book: string } | null
}

// The rules read `book_access`, which follows a change of a role only after its commit (G135). The book is the one of
// the row as it is: a move to another book is refused later
const asWriter = async (write: Write) => {
    if (write.authority !== 'user') return
    await requireBook(writerOf(write), (write.old ?? write.record).book, 'write')
}

for (const collection of [
    'books/customers',
    'books/vendors',
    'books/party_contacts',
    'books/products',
    'books/tax_agencies',
    'books/tax_rates',
] as const) {
    hooks.before(collection, 'create', asWriter)
    hooks.before(collection, 'update', asWriter)
    hooks.before(collection, 'delete', asWriter)
}

// A form will send the items of a bundle and the rates of a group in one write, so the check is one time for each book, as
// of the journal lines
for (const collection of ['books/bundle_items', 'books/tax_rate_components'] as const) {
    hooks.beforeCommit(collection, async ({ changes, user, authority, db }) => {
        if (authority !== 'user') return
        // A delete and a new insert of one id are one change, which can name two books
        const rows = (changes as readonly Change<typeof collection>[]).flatMap(({ record, old }) =>
            [old, record].filter(row => row !== null)
        )
        const writer = writerOf({ authority, user, db })
        for (const book of new Set(rows.map(row => row.book))) {
            await requireBook(writer, book, 'write')
        }
    })
}
