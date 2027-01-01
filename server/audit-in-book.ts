// The history of a record finds its book in `metadata` of each entry of the log, also when the record is gone.
// `auditCollection` has no option for it, so the entries get it on their way into the log. A post makes an account with
// this path too: a second entry from Books would name one create two times

import { hooks } from 'ferrobase:server'
import {
    type AuditConfig,
    type AuditHookDb,
    type AuditHooks,
    auditCollection,
} from '@tinycld/core/server/audit'
import { takeCleared } from './masters/uses'

const withBook: AuditHooks = {
    beforeCommit(address, run) {
        hooks.beforeCommit(address as 'books/accounts', ({ changes, user, db }) => {
            const bookOf = new Map(
                changes.map(({ id, record, old }) => [id, (record ?? old)?.book])
            )
            const log: AuditHookDb = {
                get: db.get.bind(db),
                find: db.find.bind(db),
                batch: entries =>
                    db.batch(
                        entries.map(({ create, record }) => ({
                            create,
                            record: {
                                ...record,
                                metadata: {
                                    book: bookOf.get(record.resource_id),
                                    ...(record.verb === 'deleted' &&
                                        takeCleared(record.resource_id)),
                                },
                            },
                        }))
                    ),
            }
            return run({ changes, user, db: log })
        })
    },
}

/** `auditCollection` of core for a collection whose rows have a `book`. */
export function auditInBook(address: string, config: AuditConfig = {}) {
    auditCollection({ hooks: withBook }, address, config)
}
