import { hooks, reject } from 'ferrobase:server'
import { brokenLimit } from '@tinycld/books/shared/field-limits'

const COLLECTIONS = ['books', 'settings', 'doc_sequences', 'close_overrides', 'accounts'] as const

for (const collection of COLLECTIONS) {
    const check = ({ record }: { record: Record<string, unknown> }) => {
        const broken = brokenLimit(collection, record)
        if (broken !== null) throw reject('field_limit', broken.message, { field: broken.field })
    }
    hooks.before(`books/${collection}`, 'create', check)
    hooks.before(`books/${collection}`, 'update', check)
}
