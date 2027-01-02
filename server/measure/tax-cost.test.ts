// The cost of the delete of a rate that 2,000 customers have as their default, and of the copy of a book with 1,000
// accounts and 2,000 products (plan A2, 3.11). It runs only with BOOKS_MEASURE=1. The server gives no CPU time for a
// write that passes, so a cost is a margin: the smallest limit at which 5 of 5 pass, with a new server for each limit

import { loadavg } from 'node:os'
import { newId } from '@ferrobase/client'
import { insert, remove, rows } from '@tinycld/core/server-test-helpers'
import { expect, test } from 'vitest'
import { type Ledger, startLedger } from '../../tests/ledger-world'
import { ownRateRow, serviceRow } from '../test-masters'

const RUNS = 5
// The most customers whose default a delete clears: above that it is refused
const CUSTOMERS = 2000
const ACCOUNTS = 1000
const PRODUCTS = 2000

// 10 characters of a ULID, then the number of the row
const numbers = (count: number) =>
    `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ${count})`

/** Each run deletes a rate of its own, which each of the customers has as the default. */
async function deletes(ledger: Ledger) {
    const book = ledger.books.main
    const rates: string[] = []
    for (let run = 0; run < RUNS; run++) {
        const row = await ownRateRow(ledger.server.records, book)
        rates.push((await ledger.server.records.create('books/tax_rates', row)).id)
    }
    ledger.raw(
        `${numbers(CUSTOMERS)}
         INSERT INTO books_customers
             (id, book, display_name, name_key, sort_key, code, inactive, tax_exempt, default_tax_rate)
         SELECT printf('01D0000000%016d', i), ?, 'Seeded ' || i, ? || ':seeded ' || i, 'seeded ' || i,
             'CUST-' || (i + 1), 0, 0, ? FROM n`,
        book,
        book,
        rates[0]
    )
    return async (run: number) => {
        if (run > 0) {
            ledger.raw(
                'UPDATE books_customers SET default_tax_rate = ? WHERE book = ?',
                rates[run],
                book
            )
        }
        await remove(ledger.owner, 'books/tax_rates', rates[run] as string)
    }
}

async function copies(ledger: Ledger) {
    const book = ledger.books.main
    const income = await ledger.account('income')
    const row = await serviceRow(ledger.server.records, book, { income_account: income })
    const {
        name_key: _,
        code: __,
        currency: ___,
        ...client
    } = row as typeof row & {
        name_key?: string
        code?: string
        currency?: string
    }
    await insert(ledger.owner, 'books/products', { ...client, id: client.id as string })
    const have = (await rows(ledger.owner, 'books/accounts')).filter(found => found.book === book)
    ledger.raw(
        `${numbers(ACCOUNTS - have.length)}
         INSERT INTO books_accounts
             (id, book, name, name_key, full_name, type, detail_type, inactive, currency)
         SELECT printf('01E0000000%016d', i), a.book, 'Seeded ' || i, ':seeded ' || i, 'Seeded ' || i,
             a.type, a.detail_type, 0, a.currency
         FROM n, books_accounts AS a WHERE a.id = ?`,
        income
    )
    ledger.raw(
        `${numbers(PRODUCTS - 1)}
         INSERT INTO books_products
             (id, book, type, name, code, name_key, sort_key, income_account, price, taxable, purchases, inactive,
             currency, form, fields, low_stock)
         SELECT printf('01F0000000%016d', i), p.book, p.type, 'Seeded ' || i, 'SEED-' || i, 'seeded ' || i,
             'seeded ' || i || printf('%c01F0000000%016d', 31, i), p.income_account, p.price, p.taxable,
             p.purchases, p.inactive, p.currency, p.form, p.fields, p.low_stock
         FROM n, books_products AS p WHERE p.id = ?`,
        client.id
    )
    return async (run: number) => {
        const id = newId()
        const args = {
            id,
            name: `Copy ${run}`,
            slug: `copy-${id.slice(-12).toLowerCase()}`,
            defaultLevel: 'none',
            copyFrom: book,
            copyKinds: ['accounts', 'products', 'tax_rates'],
        }
        await ledger.owner.connection.call('books.createBook', args)
    }
}

const CASES = {
    'delete of the default rate of 2,000 customers': {
        fixture: deletes,
        most: 1000,
        limit: (ms: number) => ({ 'serverCode.hookLimitMs': String(ms) }),
    },
    'copy of 1,000 accounts and 2,000 products': {
        fixture: copies,
        most: 5000,
        limit: (ms: number) => ({
            'serverCode.transactionLimitMs': String(ms),
            'serverCode.transactionWallLimitMs': String(Math.max(ms, 20_000)),
        }),
    },
}

type Case = (typeof CASES)[keyof typeof CASES]

/** The wall time of each of the runs, or null when one did not pass. */
async function timesOf({ fixture }: Case, settings: Record<string, string>) {
    let ledger: Ledger | undefined
    try {
        ledger = await startLedger(settings)
        const write = await fixture(ledger)
        const times: number[] = []
        for (let run = 0; run < RUNS; run++) {
            const started = performance.now()
            await write(run)
            times.push(performance.now() - started)
        }
        return times.sort((a, b) => a - b)
    } catch (error) {
        process.stdout.write(`refused: ${error instanceof Error ? error.message : error}\n`)
        return null
    } finally {
        await ledger?.stop()
    }
}

const say = (text: string) =>
    process.stdout.write(`MEASURE ${text}, load ${loadavg()[0]?.toFixed(1)}\n`)

test.runIf(process.env.BOOKS_MEASURE === '1').each(Object.entries(CASES))(
    '%s',
    { timeout: 900_000 },
    async (name, measured) => {
        const times = await timesOf(measured, {})
        expect(times, 'with the limits of the server').not.toBeNull()
        say(
            `${name}: wall middle ${times?.[2]?.toFixed(0)} ms, most ${times?.at(-1)?.toFixed(0)} ms`
        )
        let failed = 0
        let passed = measured.most
        expect(await timesOf(measured, measured.limit(passed))).not.toBeNull()
        while (passed - failed > Math.max(1, passed / 10)) {
            const middle = Math.floor((passed + failed) / 2)
            if (await timesOf(measured, measured.limit(middle))) passed = middle
            else failed = middle
        }
        say(`${name}: margin ${passed} ms`)
    }
)
