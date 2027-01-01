// The smallest row of each collection of the masters, for the server tests. A test writes them with full authority

import { connect, newId, type Row } from '@ferrobase/client'
import { OWNER } from './test-books'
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
    rate_ppm: 10_000,
    ...named('name', set),
})

export const componentRow = (book: string, parent: string, rate: string, position = 1) => ({
    id: newId(),
    book,
    parent,
    rate,
    position,
})

/** An account that a tax agency can name. */
export async function liabilityAccount(records: Records, book: string) {
    const name = `Tax ${newId()}`
    const row = accountRow(book, {
        name,
        name_key: `:${name}`,
        full_name: name,
        type: 'other_current_liability',
        detail_type: 'sales_tax_payable',
    })
    return (await records.create('books/accounts', row)).id
}

/** A rate with an agency and an account of its own: a write of a rate needs them, also of server code. */
export async function ownRateRow(records: Records, book: string, set: Values = {}) {
    const account = await liabilityAccount(records, book)
    const agency = await records.create('books/tax_agencies', agencyRow(book, account))
    return rateRow(book, { agency: agency.id, ...set })
}

/** The part of the harness of core that a write of a group needs. */
interface Server {
    records: Records
    url: string
    signInAs(email: string): Promise<{ id: string; token: string }>
}

/**
 * A group and its rates in one write, as the owner. A group needs at least two rates, so that a write of one record at a
 * time, which is all that `records` has, cannot make one.
 */
export async function writeGroup(server: Server, book: string, rates: string[], set: Values = {}) {
    const group = rateRow(book, { type: 'group', rate_ppm: 0, ...set })
    const components = rates.map((rate, at) => componentRow(book, group.id, rate, at + 1))
    const { token } = await server.signInAs(OWNER)
    const url = `${server.url.replace(/^http/, 'ws')}/ws`
    const connection = connect({ url, auth: () => token })
    try {
        // The server sets the key of the name
        const { name_key: _, ...row } = group as typeof group & { name_key: string }
        await connection.write([
            { op: 'insert', collection: 'books/tax_rates', row },
            ...components.map(part => ({
                op: 'insert' as const,
                collection: 'books/tax_rate_components',
                row: part,
            })),
        ])
    } finally {
        connection.close()
    }
    return { group, components }
}

/** One row of each collection of the masters in a book, by the name of the collection. */
export async function writeMasters(server: Server, book: string) {
    const { records } = server
    const account = await liabilityAccount(records, book)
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
    const tax_agencies = await records.create('books/tax_agencies', agencyRow(book, account))
    const rate = async () =>
        (await records.create('books/tax_rates', rateRow(book, { agency: tax_agencies.id }))).id
    // A group of three, so that a person can delete one of its rows. The rate of the result is in no group
    const parts = [await rate(), await rate(), await rate()]
    const { components } = await writeGroup(server, book, parts)
    const tax_rates = { id: await rate() }
    const tax_rate_components = { id: (components[2] as { id: string }).id }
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
