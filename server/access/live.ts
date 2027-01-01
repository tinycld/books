import { type Caller, hooks, type ReadDb, reject } from 'ferrobase:server'
import { requireBook, requireBooksAdmin } from './level'

// The rules read `book_access`, which follows a change after its write, and after a change of a role only after its
// commit (G135). So each write of a user also asks the live rows.

interface Write {
    readonly authority: string
    readonly user: Caller | null
    readonly db: ReadDb
}

export function writerOf({ user, db }: Write) {
    // `db.as(user)` of a job names no user to a hook, so there is no one to ask for
    if (user === null) throw reject('book_no_access', 'You do not have access to this book.')
    return { user, admin: { db } }
}

const asBookAdmin = async (write: Write & { readonly record: { readonly book: string } }) => {
    if (write.authority !== 'user') return
    await requireBook(writerOf(write), write.record.book, 'admin')
}

const asBooksAdmin = async (write: Write) => {
    if (write.authority !== 'user') return
    await requireBooksAdmin(writerOf(write))
}

hooks.before('books/books', 'update', asBooksAdmin)

hooks.before('books/admins', 'create', asBooksAdmin)
hooks.before('books/admins', 'update', asBooksAdmin)
hooks.before('books/admins', 'delete', asBooksAdmin)

hooks.before('books/book_members', 'create', asBookAdmin)
hooks.before('books/book_members', 'update', asBookAdmin)
hooks.before('books/book_members', 'delete', asBookAdmin)

hooks.before('books/settings', 'update', asBookAdmin)
hooks.before('books/doc_sequences', 'update', asBookAdmin)
hooks.before('books/close_overrides', 'create', asBookAdmin)
hooks.before('books/close_overrides', 'update', asBookAdmin)
