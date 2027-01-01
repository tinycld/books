// The form hosts of customers, vendors and products. Core checks the built-in fields and the custom fields of each
// write, after the checks of `parties.ts` and `products.ts`, which have texts of their own

import { hooks, jsonBytes, log, reject } from 'ferrobase:server'
import { customerHost, productHost, vendorHost } from '@tinycld/books/shared/form-hosts'
import { FIELDS_TOO_LARGE } from '@tinycld/books/shared/party-messages'
import { bindFormHost } from '@tinycld/core/server/forms'

// Less than the `maxBytes` of the schema, whose refusal has no words for a person. Before each hook that reads the
// value: the first read parses it, in the time that all hooks of a record share
const MOST_FIELDS_BYTES = 60 * 1024

const checkSize = ({ record }: { record: object }) => {
    if (jsonBytes(record, 'fields') > MOST_FIELDS_BYTES) {
        throw reject('fields_too_large', FIELDS_TOO_LARGE, { field: 'fields' })
    }
}

for (const collection of ['books/customers', 'books/vendors', 'books/products'] as const) {
    hooks.before(collection, 'create', checkSize)
    hooks.before(collection, 'update', checkSize)
}

bindFormHost({ hooks, reject, log }, customerHost)
bindFormHost({ hooks, reject, log }, vendorHost)
bindFormHost({ hooks, reject, log }, productHost)
