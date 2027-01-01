import { hooks, reject } from 'ferrobase:server'
import { sequenceUsedMessage } from '@tinycld/books/shared/messages'

// A next number at or below a used one would give a second document the same number
hooks.before('books/doc_sequences', 'update', ({ record, old }) => {
    const used = old.last_used ?? 0
    if (record.next_number <= used) {
        throw reject('sequence_used', sequenceUsedMessage(used), { field: 'next_number' })
    }
})
