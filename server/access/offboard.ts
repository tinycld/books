// A person who leaves loses the access to the books. The records keep the name of the person (the row of the user
// stays), and an override stays as the log and ends now. An area with an owner of a thing marks that field
// `offboard: 'reassign'`, and a guest can be the new owner

import { hooks, type Tx } from 'ferrobase:server'

const PART = 500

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
    for (let removed = 0; ; ) {
        const rows = await db.find('books/book_members', {
            where: { user: { _eq: user } },
            fields: ['user'],
            limit: PART,
        })
        for (const { id } of rows) await db.delete('books/book_members', id)
        removed += rows.length
        if (rows.length < PART) return removed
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
hooks.offboard(async ({ user, db }) => {
    return {
        booksAdminRights: await removeAdmin(db, user.id),
        bookMemberships: await removeMemberships(db, user.id),
        closeOverridesEnded: await endOverrides(db, user.id, Date.now()),
    }
})
