// A person who leaves loses the access to the books. The records keep the name of the person (the row of the user
// stays), and an override stays as the log and ends now. An area with an owner of a thing marks that field
// `offboard: 'reassign'`. Core refuses a guest as the new owner

import { hooks, type Tx } from 'ferrobase:server'
import { auditEvent } from '@tinycld/core/server/audit'

const PART = 500
/** The books that the log entry names. The count has each membership. */
const NAMED_BOOKS = 50

// No `beforeCommit` hook runs in the delete of a user. The after hook of `users` removes the rows of `book_access`

async function removeAdmin(db: Tx, user: string) {
    const [grant] = await db.find('books/admins', {
        where: { user: { _eq: user } },
        fields: ['user'],
        limit: 1,
    })
    if (grant === undefined) return 0
    await db.delete('books/admins', grant.id)
    return 1
}

async function removeMemberships(db: Tx, user: string) {
    const books: string[] = []
    for (let removed = 0; ; ) {
        const rows = await db.find('books/book_members', {
            where: { user: { _eq: user } },
            fields: ['book'],
            limit: PART,
        })
        for (const { id, book } of rows) {
            await db.delete('books/book_members', id)
            if (books.length < NAMED_BOOKS) books.push(book)
        }
        removed += rows.length
        if (rows.length < PART) return { removed, books }
    }
}

async function endOverrides(db: Tx, user: string, now: number) {
    for (let ended = 0; ; ) {
        const rows = await db.find('books/close_overrides', {
            where: { user: { _eq: user }, expires_at: { _gt: now } },
            fields: ['user'],
            limit: PART,
        })
        for (const { id } of rows) {
            await db.update('books/close_overrides', id, { expires_at: now })
        }
        ended += rows.length
        if (rows.length < PART) return ended
    }
}

// The dialog of the delete shows the name of each count that is not zero
hooks.offboard(async ({ user, actor, db }) => {
    const booksAdminRights = await removeAdmin(db, user.id)
    const { removed: bookMemberships, books } = await removeMemberships(db, user.id)
    const closeOverridesEnded = await endOverrides(db, user.id, Date.now())
    const counts = { booksAdminRights, bookMemberships, closeOverridesEnded }
    // The writes of the offboard run no `beforeCommit` hook, so no entry comes from the records
    if (Object.values(counts).some(count => count > 0)) {
        await auditEvent(db, {
            // A delete of a user that is refused takes the entry back with it
            key: null,
            verb: 'books.access_removed',
            resourceType: 'users',
            resourceId: user.id,
            label: user.name,
            // Null: the CLI or a seed deletes. Ferrobase refuses the delete in a session of a token or of an
            // impersonation, so there is no `via`
            actor: actor?.id ?? null,
            via: null,
            metadata: { ...counts, books },
        })
    }
    return counts
})
