// A delete clears the links of at most 2,000 records with one statement. Above that it is refused with a text, before
// the update: the hook has little time, and a refusal of the server for the time says nothing to a person

import { newId } from '@ferrobase/client'
import { insert, remove } from '@tinycld/core/server-test-helpers'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { type Ledger, startLedger } from '../tests/ledger-world'
import { ownRateRow } from './test-masters'

const MOST = 2000

let ledger: Ledger

beforeAll(async () => {
    ledger = await startLedger()
})

afterAll(async () => {
    await ledger?.stop()
})

// 10 characters of a ULID, then the number of the row: a raw write needs an id of that form
function seed(count: number, statement: (prefix: string) => string, ...values: string[]) {
    ledger.raw(
        `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ${count}) ${statement(`01${newId().slice(-8)}`)}`,
        ...values
    )
}

const countOf = (table: string, column: string, id: string) =>
    Number(
        ledger.raw<{ count: number }>(
            `SELECT count(*) AS count FROM ${table} WHERE ${column} = ?`,
            id
        )[0]?.count
    )

interface Link {
    name: string
    table: string
    column: string
    /** Makes the record that a delete removes, and `count` records that link to it */
    make: (count: number) => Promise<string>
    collection: string
    message: string
}

const LINKS: Link[] = [
    {
        name: 'the default tax rate of customers',
        table: 'books_customers',
        column: 'default_tax_rate',
        collection: 'books/tax_rates',
        message: 'This tax rate is the default of 2,001 customers. Make it inactive instead.',
        make: async count => {
            const book = ledger.books.main
            const row = await ownRateRow(ledger.server.records, book)
            const { id } = await ledger.server.records.create('books/tax_rates', row)
            seed(
                count,
                prefix => `INSERT INTO books_customers
                    (id, book, display_name, name_key, sort_key, code, inactive, tax_exempt, default_tax_rate)
                    SELECT printf('${prefix}%016d', i), ?1, '${prefix}' || i, '${prefix}' || i, '${prefix}' || i,
                        '${prefix}' || i, 0, 0, ?2 FROM n`,
                book,
                id
            )
            return id
        },
    },
    {
        name: 'the expense account of vendors',
        table: 'books_vendors',
        column: 'expense_account',
        collection: 'books/accounts',
        message: 'This account is the expense account of 2,001 vendors. Make it inactive instead.',
        make: async count => {
            const book = ledger.books.main
            const id = await ledger.account('expense')
            seed(
                count,
                prefix => `INSERT INTO books_vendors
                    (id, book, display_name, name_key, sort_key, code, inactive, track_1099, expense_account)
                    SELECT printf('${prefix}%016d', i), ?1, '${prefix}' || i, '${prefix}' || i, '${prefix}' || i,
                        '${prefix}' || i, 0, 0, ?2 FROM n`,
                book,
                id
            )
            return id
        },
    },
    {
        name: 'the preferred vendor of products',
        table: 'books_products',
        column: 'preferred_vendor',
        collection: 'books/vendors',
        message: 'This vendor is the preferred vendor of 2,001 products. Make it inactive instead.',
        make: async count => {
            const book = ledger.books.main
            const id = newId()
            await insert(ledger.owner, 'books/vendors', { id, book, display_name: `Vendor ${id}` })
            seed(
                count,
                prefix => `INSERT INTO books_products
                    (id, book, type, name, code, name_key, sort_key, price, taxable, purchases, inactive, currency,
                     form, fields, low_stock, preferred_vendor)
                    SELECT printf('${prefix}%016d', i), ?1, 'service', '${prefix}' || i, '${prefix}' || i,
                        '${prefix}' || i, '${prefix}' || i, 0, 0, 0, 0, 'USD', NULL, '{}', 0, ?2 FROM n`,
                book,
                id
            )
            return id
        },
    },
]

describe.each(LINKS)('$name', ({ table, column, collection, message, make }) => {
    test(`a delete clears ${MOST} of them`, { timeout: 5_000 }, async () => {
        const id = await make(MOST)
        await remove(ledger.owner, collection, id)
        expect(countOf(table, column, id)).toBe(0)
        expect(await ledger.server.records.get(collection, id)).toBeNull()
    })

    test(`a delete with ${MOST + 1} of them is refused, and changes nothing`, {
        timeout: 5_000,
    }, async () => {
        const id = await make(MOST + 1)
        await expect(remove(ledger.owner, collection, id)).rejects.toMatchObject({
            code: 'rejected',
            reason: 'too_many_links',
            message,
        })
        expect(countOf(table, column, id)).toBe(MOST + 1)
        expect(await ledger.server.records.get(collection, id)).not.toBeNull()
    })
})
