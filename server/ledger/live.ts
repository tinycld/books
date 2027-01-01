// The live check of a write of a user in the ledger. It is registered before each other `before` hook of the ledger, so
// that its refusal comes first. The lines have no such hook: `drafts.ts` asks one time for each book of a write

import { hooks } from 'ferrobase:server'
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

for (const collection of ['books/accounts', 'books/journal_entries'] as const) {
    hooks.before(collection, 'create', asWriter)
    hooks.before(collection, 'update', asWriter)
    hooks.before(collection, 'delete', asWriter)
}
