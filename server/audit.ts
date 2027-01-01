import { hooks } from 'ferrobase:server'
import { auditCollection } from '@tinycld/core/server/audit'

auditCollection({ hooks }, 'books/books', { label: 'name', typeName: 'Book' })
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
auditCollection({ hooks }, 'books/close_overrides', {
    label: 'reason',
    typeName: 'Close date override',
})
