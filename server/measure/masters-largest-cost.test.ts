// The writes whose raw statement moves the most bytes (`writes.maxChangeBytes`, 256 MiB): the delete of an account
// that many vendors name, and the rename of a customer with many sub-customers. It runs only with BOOKS_MEASURE=1 and
// prints what passes; it is no assertion of a limit

import { loadavg } from 'node:os'
import { newId } from '@ferrobase/client'
import { insert, remove, update } from '@tinycld/core/server-test-helpers'
import { test } from 'vitest'
import { type Ledger, startLedger } from '../../tests/ledger-world'

const ADDRESS = JSON.stringify(
    Object.fromEntries(
        ['line1', 'line2', 'city', 'region', 'postal_code', 'country'].map(part => [
            part,
            'é'.repeat(200),
        ])
    )
)

// One statement of SQL for the text of `n` characters `c`
const times = (c: string, n: number) => `replace(hex(zeroblob(${n})), '00', '${c}')`
const NUMBERS = (count: number) =>
    `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ${count})`

// The server checks that a row of a raw write has a ULID: 10 characters of time, then 16 digits
const prefix = () => `01${newId().slice(-8)}`

// The largest vendor that the hooks accept, or the smallest
function vendors(ledger: Ledger, account: string, count: number, large: boolean) {
    const tag = prefix()
    const name = large ? `${times('😀', 190)} || '${tag}' || i` : `'${tag}' || i`
    const columns = large
        ? `company, first_name, last_name, legal_name, account_number, phone, mobile, email, website, notes, address,
           fields`
        : 'notes'
    const values = large
        ? `${times('😀', 200)}, ${times('é', 100)}, ${times('é', 100)}, ${times('é', 200)}, ${times('é', 100)},
           ${times('1', 40)}, ${times('1', 40)}, ${times('a', 242)} || '@example.com',
           ${times('a', 1990)} || '.com', ${times('😀', 5000)}, ?3, '{"a":"' || ${times('x', 60_000)} || '"}'`
        : "''"
    ledger.raw(
        `${NUMBERS(count)}
         INSERT INTO books_vendors
             (id, book, display_name, name_key, sort_key, code, expense_account, inactive, track_1099, ${columns})
         SELECT printf('%s%016d', ?1, i), ?2, ${name}, ${name}, ${name}, ?1 || i, ?4, 0, 0, ${values} FROM n`,
        tag,
        ledger.books.main,
        ...(large ? [ADDRESS, account] : [null, account])
    )
}

function subCustomers(ledger: Ledger, parent: string, count: number) {
    const tag = prefix()
    const name = `${times('😀', 190)} || '${tag}' || i`
    ledger.raw(
        `${NUMBERS(count)}
         INSERT INTO books_customers
             (id, book, display_name, name_key, sort_key, code, parent, inactive, tax_exempt, company, notes,
              billing_address, shipping_address, fields)
         SELECT printf('%s%016d', ?1, i), ?2, ${name}, ${name}, ${name}, ?1 || i, ?3, 0, 0, ${times('😀', 200)},
             ${times('😀', 5000)}, ?4, ?4, '{"a":"' || ${times('x', 60_000)} || '"}' FROM n`,
        tag,
        ledger.books.main,
        parent,
        ADDRESS
    )
}

const outcome = async (write: () => Promise<unknown>) => {
    const started = performance.now()
    const result = await write().then(
        () => 'passes',
        (error: { code?: string; reason?: string; message: string }) =>
            `refused ${error.code} ${error.reason ?? ''} ${error.message}`
    )
    return `${result}, wall ${(performance.now() - started).toFixed(0)} ms, load ${loadavg()[0]?.toFixed(0)}`
}

async function accountDelete(ledger: Ledger, count: number, large: boolean) {
    const id = newId()
    const book = ledger.books.main
    const row = { id, book, name: `A ${id}`, type: 'expense', detail_type: 'rent_lease' }
    await insert(ledger.owner, 'books/accounts', row)
    vendors(ledger, id, count, large)
    const found = await outcome(() => remove(ledger.owner, 'books/accounts', id))
    const size = large ? 'large' : 'small'
    process.stdout.write(`MEASURE delete of an account of ${count} ${size} vendors: ${found}\n`)
}

async function parentRename(ledger: Ledger, count: number) {
    const id = newId()
    const row = { id, book: ledger.books.main, display_name: `Parent ${id}` }
    await insert(ledger.owner, 'books/customers', row)
    subCustomers(ledger, id, count)
    const found = await outcome(() =>
        update(ledger.owner, 'books/customers', id, { display_name: `Renamed ${id}` })
    )
    process.stdout.write(`MEASURE rename of a parent of ${count} large sub-customers: ${found}\n`)
}

test.runIf(process.env.BOOKS_MEASURE === '1')(
    'the delete of an account of many vendors, and the rename of a large parent',
    { timeout: 540_000 },
    async () => {
        const ledger = await startLedger({})
        try {
            await accountDelete(ledger, 10_000, false)
            for (const count of [25, 50, 100, 200, 400, 700, 1000]) {
                await accountDelete(ledger, count, true)
            }
            for (const count of [25, 50, 100, 200, 400, 700, 1000]) {
                await parentRename(ledger, count)
            }
        } finally {
            await ledger.stop()
        }
    }
)
