import { hooks, reject } from 'ferrobase:server'
import {
    OVERRIDE_EXPIRED,
    OVERRIDE_FIXED,
    OVERRIDE_NOT_EXTENDED,
} from '@tinycld/books/shared/messages'

// An override is the log of why a person could write into a closed period. So only its expiry changes, and only to an
// earlier time. No rule permits a delete

hooks.before('books/close_overrides', 'create', ({ record, user, authority }) => {
    if (record.expires_at <= Date.now()) {
        throw reject('override_expired', OVERRIDE_EXPIRED, { field: 'expires_at' })
    }
    // The log names the person who gave the override. No client writes the field
    if (authority === 'user' && user !== null) record.granted_by = user.id
})

const FIXED = ['book', 'user', 'reason', 'granted_by'] as const

// The delete of a user clears `granted_by` by the relation, which runs no `before` hook
hooks.before('books/close_overrides', 'update', ({ record, old }) => {
    for (const field of FIXED) {
        if (record[field] !== old[field]) throw reject('field_fixed', OVERRIDE_FIXED, { field })
    }
    if (record.expires_at > old.expires_at) {
        throw reject('override_extended', OVERRIDE_NOT_EXTENDED, { field: 'expires_at' })
    }
})
