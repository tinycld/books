import { type Change, cron, hooks, jobs, log, type Tx } from 'ferrobase:server'
import { z } from 'zod'
import { startAutoReverse } from '../ledger/jobs'
import { ensureFirstBook } from './lifecycle'
import { rebuildAccess } from './rebuild'

const JOB = 'books.access'
/** The users of one transaction of the job. */
const JOB_USERS = 200
/** The rows of one transaction of the job, which has 1 s. */
const JOB_ROWS = 2_000
/** Half of the 10 s that one run has. */
const RUN_BUDGET_MS = 5_000
/** The members of a book whose rows change in the write itself. */
const NAMED = 100
const COUNT = { measures: [{ fn: 'count' as const, as: 'count' }] }

const jobPayload = z.object({
    after: z.string(),
    books: z.array(z.string()).optional(),
    /** The run looks for rows that a hook missed, so a change is worth a line in the log */
    repair: z.boolean(),
})
type JobPayload = z.infer<typeof jobPayload>

async function partOfUsers(db: Tx, after: string, limit: number) {
    const users = await db.find('users', {
        where: { id: { _gt: after } },
        orderBy: [{ field: 'id', direction: 'asc' }],
        fields: ['role'],
        limit,
    })
    return users.map(user => user.id)
}

// Each part is safe to run again: it writes only the rows that differ
jobs.define<JobPayload>(JOB, async ({ payload, db }) => {
    const { after, books, repair } = jobPayload.parse(payload)
    const end = Date.now() + RUN_BUDGET_MS
    const count = books?.length ?? (await db.aggregate('books/books', COUNT))[0]?.values.count
    const size = Math.max(1, Math.min(JOB_USERS, Math.floor(JOB_ROWS / Number(count || 1))))
    let last = after
    do {
        const from = last
        const part = await db.transaction(async tx => {
            const users = await partOfUsers(tx, from, size)
            const changed = users.length ? await rebuildAccess(tx, { users, books }) : 0
            return { changed, last: users.at(-1) ?? from, isFull: users.length === size }
        })
        if (repair && part.changed > 0) {
            log.warn('books.access', 'the rebuild changed access rows', { count: part.changed })
        }
        if (!part.isFull) return
        last = part.last
    } while (Date.now() < end)
    await jobs.enqueue(JOB, { after: last, books, repair })
})

const start: JobPayload = { after: '', repair: true }
cron.schedule(JOB, '40 3 * * *', JOB, { payload: start })
// A new installation gets its first book here, before the server takes a request. A new build can also come with other
// rules of the levels, and a restored backup with old rows
hooks.build(async ({ db }) => {
    await ensureFirstBook(db)
    await jobs.enqueue(JOB, start)
    // A package has one build hook
    await startAutoReverse()
})

/** The users whom these changes name, before and after. */
function usersOf(
    changes: readonly { record: { user: string } | null; old: { user: string } | null }[]
) {
    const users = changes.flatMap(({ record, old }) => [record?.user, old?.user])
    return [...new Set(users.filter(user => user !== undefined))]
}

const changesLevels = ({ operation, record, old }: Change<'books/books'>) =>
    operation === 'create' ||
    (operation === 'update' &&
        (record?.default_level !== old?.default_level || record?.archived !== old?.archived))

// A book has a row for each user, so its change writes many rows: 100 ms are not enough for all of them. The write
// gets the rows of the person who makes it and of the members, and a job writes the rows of the others. Until then
// the others read with their old rows. No write trusts those: `requireBook` reads the live rows.
hooks.beforeCommit('books/books', async ({ changes, user, db }) => {
    const books = changes.filter(changesLevels).map(change => change.id)
    if (books.length === 0) return
    const members = await db.find('books/book_members', {
        where: { book: { _in: books.slice(0, NAMED) } },
        fields: ['user'],
        limit: NAMED,
    })
    const named = [...new Set([...(user ? [user.id] : []), ...members.map(member => member.user)])]
    if (named.length > 0) await rebuildAccess(db, { users: named, books })
    await jobs.enqueue(JOB, { after: '', books, repair: false })
})

hooks.beforeCommit('books/book_members', async ({ changes, db }) => {
    await rebuildAccess(db, { users: usersOf(changes) })
})

hooks.beforeCommit('books/admins', async ({ changes, db }) => {
    await rebuildAccess(db, { users: usersOf(changes) })
})

hooks.beforeCommit('core/org_pkg_access', async ({ changes, db }) => {
    const ofBooks = changes.filter(
        ({ record, old }) => record?.pkg === 'books' || old?.pkg === 'books'
    )
    if (ofBooks.length > 0) await rebuildAccess(db, { users: usersOf(ofBooks) })
})

// Ferrobase runs no hook in the transaction of a change of a role (G135). Until this run, a person who loses a role
// still reads what the old rows show
hooks.after('users', 'create', async ({ record, db }) => {
    await db.transaction(tx => rebuildAccess(tx, { users: [record.id] }))
})

hooks.after('users', 'update', async ({ record, old, db }) => {
    if (record.role === old.role && record.disabled === old.disabled) return
    await db.transaction(tx => rebuildAccess(tx, { users: [record.id] }))
})
