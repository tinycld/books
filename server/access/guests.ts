// A guest is never an admin of a book or of Books. So no person makes a guest one. A row from before the person became
// a guest stays and has no effect: `shared/access-level.ts` caps the level

import { type Caller, type HookAuthority, hooks, type ReadDb, reject } from 'ferrobase:server'
import { GUEST_BOOK_ADMIN, GUEST_BOOKS_ADMIN } from '@tinycld/books/shared/messages'

interface Write {
    readonly authority: HookAuthority
    readonly user: Caller | null
    readonly db: ReadDb
}

// A seed and the CLI have no person. Code that writes with full authority for a person has the caller
const isOfPerson = ({ authority, user }: Write) => authority === 'user' || user !== null

async function isGuest(db: ReadDb, id: string) {
    const account = await db.get('users', id, { fields: ['role'] })
    return account?.role === 'guest'
}

const noGuestBookAdmin = async (
    write: Write & { readonly record: { readonly user: string; readonly role: string } }
) => {
    const { record, db } = write
    if (!isOfPerson(write) || record.role !== 'admin') return
    if (await isGuest(db, record.user)) {
        throw reject('book_guest_admin', GUEST_BOOK_ADMIN, { field: 'role' })
    }
}

const noGuestBooksAdmin = async (write: Write & { readonly record: { readonly user: string } }) => {
    const { record, db } = write
    if (!isOfPerson(write)) return
    if (await isGuest(db, record.user)) {
        throw reject('books_guest_admin', GUEST_BOOKS_ADMIN, { field: 'user' })
    }
}

hooks.before('books/book_members', 'create', noGuestBookAdmin)
hooks.before('books/book_members', 'update', noGuestBookAdmin)
hooks.before('books/admins', 'create', noGuestBooksAdmin)
hooks.before('books/admins', 'update', noGuestBooksAdmin)
