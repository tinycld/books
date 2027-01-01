// The cost of two writes of customers (plan A2, 3.11). It runs only with BOOKS_MEASURE=1. The server gives no CPU time
// for a hook that passes, so a cost is a margin: the smallest limit at which 5 of 5 writes pass

import { loadavg } from 'node:os'
import { newId } from '@ferrobase/client'
import { insert, rows, update } from '@tinycld/core/server-test-helpers'
import { expect, test } from 'vitest'
import { type Ledger, startLedger } from '../../tests/ledger-world'

const CUSTOMERS = 'books/customers'
const RUNS = 5
const SUB_CUSTOMERS = 1000
const OTHERS = 10_000
// Six custom fields of a form: almost the 60 KiB that `fields` can hold
const CUSTOM = ['a', 'b', 'c', 'd', 'e', 'f']

const LIMITS = {
    'before of one record (default 100)': (ms: number) => ({
        'serverCode.hookLimitMs': String(ms),
    }),
    'beforeCommit of one collection (default 100)': (ms: number) => ({
        'serverCode.beforeCommitLimitMs': String(ms),
    }),
    'all hooks of the write (default 5000)': (ms: number) => ({
        'serverCode.transactionHookLimitMs': String(ms),
        'serverCode.hookWallLimitMs': String(Math.max(ms, 20_000)),
    }),
}

// With no hook, so that the start takes seconds: the codes all start as the code of the new customer does, which is the
// most that the hook can read
function fill(ledger: Ledger, book: string, parent: string | null, count: number, code: string) {
    ledger.raw(
        `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ${count})
         INSERT INTO books_customers
             (id, book, display_name, name_key, sort_key, code, parent, inactive, tax_exempt)
         SELECT printf('%s%016d', ?, i), ?, 'Seeded ' || i, ? || ':seeded ' || i,
             'seeded ' || i, ? || '-' || (i + 1), ?, 0, 0 FROM n`,
        // 10 characters of a ULID, which has no U
        `01${code === 'SUB' ? 'B' : 'C'}`.padEnd(10, '0'),
        book,
        parent ?? '',
        code,
        parent
    )
}

const ADDRESS = Object.fromEntries(
    ['line1', 'line2', 'city', 'region', 'postal_code', 'country'].map(part => [
        part,
        'é'.repeat(200),
    ])
)

/** The largest customer that a person can write, and the rename of a parent with 1,000 sub-customers. */
async function world(settings: Record<string, string>) {
    const ledger = await startLedger(settings)
    const book = ledger.books.main
    const parent = newId()
    await insert(ledger.owner, CUSTOMERS, { id: parent, book, display_name: 'Parent' })
    fill(ledger, book, null, OTHERS, 'CUST')
    const renamed = newId()
    await insert(ledger.owner, CUSTOMERS, { id: renamed, book, display_name: 'Renamed' })
    fill(ledger, book, renamed, SUB_CUSTOMERS, 'SUB')
    // The default form of the customers is there after the first customer. Its custom fields hold the large value
    const [form] = await rows(ledger.owner, 'core/forms')
    const definition = form?.definition as { fields: object[] }
    const custom = CUSTOM.map(key => ({
        key,
        kind: 'textarea',
        label: key,
        page: 'main',
        width: 'full',
        required: false,
        hidden: false,
    }))
    await ledger.server.records.update('core/forms', String(form?.id), {
        definition: { ...definition, fields: [...definition.fields, ...custom] },
    })
    const create = async () => {
        const row = {
            id: newId(),
            book,
            // No letter of the code alphabet, so the code has the base of all seeded rows
            display_name: `${'李'.repeat(160)} ${newId().slice(-12).replace(/./g, '明')}${Math.random()}`,
            parent,
            notes: 'é'.repeat(5000),
            billing_address: ADDRESS,
            shipping_address: ADDRESS,
            fields: Object.fromEntries(CUSTOM.map(key => [key, 'x'.repeat(9_900)])),
        }
        const started = performance.now()
        await insert(ledger.owner, CUSTOMERS, row)
        return performance.now() - started
    }
    let turn = 0
    const rename = async () => {
        turn++
        const started = performance.now()
        await update(ledger.owner, CUSTOMERS, renamed, { display_name: `Renamed ${turn}` })
        return performance.now() - started
    }
    return { ledger, writes: { create, rename } }
}

type Write = 'create' | 'rename'

async function passes(settings: Record<string, string>, write: Write) {
    let started: Awaited<ReturnType<typeof world>>
    try {
        started = await world(settings)
    } catch {
        // A limit below the cost of the start
        return false
    }
    try {
        for (let run = 0; run < RUNS; run++) await started.writes[write]()
        return true
    } catch {
        return false
    } finally {
        await started.ledger.stop()
    }
}

/** The smallest limit at which each write passes, by halves. */
async function margin(limit: keyof typeof LIMITS, write: Write, most: number) {
    let failed = 0
    let passed = most
    expect(await passes(LIMITS[limit](passed), write), `${limit} at ${most} ms`).toBe(true)
    while (passed - failed > Math.max(1, passed / 10)) {
        const middle = Math.floor((passed + failed) / 2)
        if (await passes(LIMITS[limit](middle), write)) passed = middle
        else failed = middle
    }
    return passed
}

test.runIf(process.env.BOOKS_MEASURE === '1')(
    'the writes of a customer with 10,000 customers, and a rename with 1,000 sub-customers',
    { timeout: 900_000 },
    async () => {
        const { ledger, writes } = await world({})
        try {
            for (const [name, write] of Object.entries(writes)) {
                const times: number[] = []
                for (let run = 0; run < RUNS; run++) times.push(await write())
                times.sort((a, b) => a - b)
                process.stdout.write(
                    `MEASURE ${name}: wall middle ${times[2]?.toFixed(0)} ms, most ${times.at(-1)?.toFixed(0)}, load ${loadavg()[0]?.toFixed(0)}\n`
                )
            }
        } finally {
            await ledger.stop()
        }
        for (const write of ['create', 'rename'] as const) {
            for (const limit of Object.keys(LIMITS) as (keyof typeof LIMITS)[]) {
                const found = await margin(limit, write, limit.startsWith('all') ? 5000 : 1000)
                process.stdout.write(
                    `MEASURE ${write}, ${limit}: margin ${found} ms, load ${loadavg()[0]?.toFixed(0)}\n`
                )
            }
        }
    }
)
