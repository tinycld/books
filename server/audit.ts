import { hooks } from 'ferrobase:server'
import { type AuditHookDb, type AuditHooks, auditCollection } from '@tinycld/core/server/audit'

// The request names the source of a copy, which a reader of the log need not know
auditCollection({ hooks }, 'books/books', {
    label: 'name',
    redact: ['create_request'],
    typeName: 'Book',
})
// A record of two ids has no name of its own
auditCollection({ hooks }, 'books/book_members', { label: [], typeName: 'Book member' })
auditCollection({ hooks }, 'books/admins', { label: [], typeName: 'Books admin' })
auditCollection({ hooks }, 'books/settings', {
    label: 'business_name',
    redact: ['tax_id'],
    typeName: 'Books settings',
})
auditCollection({ hooks }, 'books/doc_sequences', {
    label: 'doc_type',
    typeName: 'Document numbering',
})
// The history of an account finds its book in `metadata` of each entry, also when the account is gone.
// `auditCollection` has no option for it, so the entries get it on their way into the log. A post makes an account with
// this path too: a second entry from Books would name one create two times
const accountsWithBook: AuditHooks = {
    beforeCommit(address, run) {
        hooks.beforeCommit(address as 'books/accounts', ({ changes, user, db }) => {
            const bookOf = new Map(
                changes.map(({ id, record, old }) => [id, (record ?? old)?.book])
            )
            const withBook: AuditHookDb = {
                get: db.get.bind(db),
                find: db.find.bind(db),
                batch: entries =>
                    db.batch(
                        entries.map(({ create, record }) => ({
                            create,
                            record: {
                                ...record,
                                metadata: { book: bookOf.get(record.resource_id) },
                            },
                        }))
                    ),
            }
            return run({ changes, user, db: withBook })
        })
    },
}
auditCollection({ hooks: accountsWithBook }, 'books/accounts', {
    label: 'name',
    typeName: 'Account',
})
auditCollection({ hooks }, 'books/close_overrides', {
    label: 'reason',
    typeName: 'Close date override',
})
