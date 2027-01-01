// The live check of a write of a user in the ledger. It is registered before each other `before` hook of the ledger, so
// that its refusal comes first. The lines have no such hook: `drafts.ts` asks one time for each book of a write

import { type Caller, hooks } from 'ferrobase:server'
import { noAccess, requireBook } from '../access/level'

// `db.as(user)` of a job names no user to a hook, so there is no one to ask for
function writerOf(user: Caller | null) {
    if (user === null) throw noAccess()
    return user
}

const ENTRIES = 'books/journal_entries'

hooks.before(ENTRIES, 'create', async ({ authority, user, record, db }) => {
    if (authority !== 'user') return
    await requireBook({ user: writerOf(user), admin: { db } }, record.book, 'write')
})

// The book of the row as it is: a move to another book is refused later
hooks.before(ENTRIES, 'update', async ({ authority, user, old, db }) => {
    if (authority !== 'user') return
    await requireBook({ user: writerOf(user), admin: { db } }, old.book, 'write')
})

hooks.before(ENTRIES, 'delete', async ({ authority, user, record, db }) => {
    if (authority !== 'user') return
    await requireBook({ user: writerOf(user), admin: { db } }, record.book, 'write')
})
