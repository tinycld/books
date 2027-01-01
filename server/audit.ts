import { hooks } from 'ferrobase:server'
import { type AuditHookDb, type AuditHooks, auditCollection } from '@tinycld/core/server/audit'
import { AUDITED, withBookIn } from './audited'
import { takeCleared } from './masters/uses'

// The history of a record finds its book in `metadata` of each entry, also when the record is gone.
// `auditCollection` has no option for it, so the entries get it on their way into the log. A second entry from Books
// would name one change two times
const withBook = (field: 'id' | 'book'): AuditHooks => ({
    beforeCommit(address, run) {
        // The type of the hooks wants the name of one collection
        hooks.beforeCommit(address as 'books/accounts', async ({ changes, user, db }) => {
            // Each delete takes its note, also one of no user, which gets no entry
            const cleared = new Map<string, Record<string, number>>()
            if (address === 'books/accounts' || address === 'books/vendors') {
                for (const { id, record } of changes) {
                    if (record !== null) continue
                    const found = await takeCleared(address, id)
                    if (found !== null) cleared.set(id, found)
                }
            }
            const bookOf = new Map(
                changes.map(({ id, record, old }) => {
                    const row: Readonly<Record<string, unknown>> | null = record ?? old
                    return [id, row?.[field]]
                })
            )
            const logDb: AuditHookDb = {
                get: db.get.bind(db),
                find: db.find.bind(db),
                batch: entries =>
                    db.batch(
                        entries.map(({ create, record }) => ({
                            create,
                            record: {
                                ...record,
                                metadata: withBookIn(
                                    {
                                        ...(record.metadata as object | null | undefined),
                                        // The links that the delete of this record cleared
                                        ...(record.verb === 'deleted' &&
                                            cleared.get(record.resource_id)),
                                    },
                                    bookOf.get(record.resource_id)
                                ),
                            },
                        }))
                    ),
            }
            return run({ changes, user, db: logDb })
        })
    },
})

for (const [address, { book, ...config }] of Object.entries(AUDITED)) {
    auditCollection({ hooks: book === null ? hooks : withBook(book) }, address, config)
}
