// The smallest row of each collection of the masters, for the server tests. A test writes them with full authority

import { newId, type Row } from '@ferrobase/client'
import { accountRow } from './test-ledger'

type Values = Row

// Not the type of the harness of core: this file is no test file, and the types of the package have no Node
interface Records {
    create(collection: string, data: Values): Promise<{ id: string }>
}

// A name and its key, which no other row of a test has
const named = (field: 'name' | 'display_name', set: Values) => {
    const name = `Aspen ${newId()}`
    return { [field]: name, name_key: name.toLowerCase(), ...set }
}

const partyRow = (book: string, set: Values) => ({
    id: newId(),
    book,
    ...named('display_name', set),
    code: newId().slice(-12),
})

export const customerRow = (book: string, set: Values = {}) => partyRow(book, set)
export const vendorRow = (book: string, set: Values = {}) => partyRow(book, set)

export const contactRow = (book: string, set: Values) => ({
    id: newId(),
    book,
    name: 'Ada',
    ...set,
})

export const productRow = (book: string, set: Values = {}) => ({
    id: newId(),
    book,
    type: 'service',
    ...named('name', {}),
    code: newId().slice(-12),
    currency: 'USD',
    ...set,
})

/** A service with an income account of its own: a write of a service needs one, and a write of server code too. */
export async function serviceRow(records: Records, book: string, set: Values = {}) {
    const name = `Income ${newId()}`
    const account = await records.create(
        'books/accounts',
        accountRow(book, {
            name,
            name_key: `:${name}`,
            full_name: name,
            type: 'income',
            detail_type: 'service_income',
        })
    )
    // An account in `set` wins
    return { income_account: account.id, ...productRow(book, set) }
}

export const bundleItemRow = (book: string, bundle: string, product: string) => ({
    id: newId(),
    book,
    bundle,
    product,
    quantity: 1,
    position: 1,
})

export const agencyRow = (book: string, account: string, set: Values = {}) => ({
    id: newId(),
    book,
    account,
    ...named('name', set),
})

export const rateRow = (book: string, set: Values = {}) => ({
    id: newId(),
    book,
    type: 'rate',
    ...named('name', set),
    rate_ppm: 10_000,
})

export const componentRow = (book: string, parent: string, rate: string) => ({
    id: newId(),
    book,
    parent,
    rate,
    position: 1,
})

/** One row of each collection of the masters in a book, by the name of the collection. */
export async function writeMasters({ records }: { records: Records }, book: string) {
    const name = `Tax ${newId()}`
    const account = await records.create(
        'books/accounts',
        accountRow(book, {
            name,
            name_key: `:${name}`,
            full_name: name,
            type: 'other_current_liability',
            detail_type: 'sales_tax_payable',
        })
    )
    const customers = await records.create('books/customers', customerRow(book))
    const vendors = await records.create('books/vendors', vendorRow(book))
    const party_contacts = await records.create(
        'books/party_contacts',
        contactRow(book, { customer: customers.id })
    )
    // A product on no bundle, which a person can delete, and another one for the item
    const products = await records.create('books/products', await serviceRow(records, book))
    const onBundle = await records.create('books/products', await serviceRow(records, book))
    const bundle = await records.create('books/products', productRow(book, { type: 'bundle' }))
    const bundle_items = await records.create(
        'books/bundle_items',
        bundleItemRow(book, bundle.id, onBundle.id)
    )
    const tax_agencies = await records.create('books/tax_agencies', agencyRow(book, account.id))
    const tax_rates = await records.create(
        'books/tax_rates',
        rateRow(book, { agency: tax_agencies.id })
    )
    const group = await records.create('books/tax_rates', rateRow(book, { type: 'group' }))
    const tax_rate_components = await records.create(
        'books/tax_rate_components',
        componentRow(book, group.id, tax_rates.id)
    )
    return {
        customers,
        vendors,
        party_contacts,
        products,
        bundle_items,
        tax_agencies,
        tax_rates,
        tax_rate_components,
    }
}
