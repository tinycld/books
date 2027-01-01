// The cost of the save of a bundle of 50 items (plan A2, 3.11). It runs only with BOOKS_MEASURE=1. The server gives no
// CPU time for a hook that passes, so a cost is a margin: the smallest limit at which 5 of 5 writes pass

import { loadavg } from 'node:os'
import { newId } from '@ferrobase/client'
import { insert } from '@tinycld/core/server-test-helpers'
import { expect, test } from 'vitest'
import { startLedger } from '../../tests/ledger-world'

const PRODUCTS = 'books/products'
const ITEMS = 'books/bundle_items'
const RUNS = 5
const ROWS = 50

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

/** A new bundle with 50 items, and the replacement of all of them: the largest saves of a bundle. */
async function world(settings: Record<string, string>) {
    const ledger = await startLedger(settings)
    const book = ledger.books.main
    const income = await ledger.account('income')
    const product = newId()
    await insert(ledger.owner, PRODUCTS, {
        id: product,
        book,
        type: 'service',
        name: 'Cable',
        income_account: income,
    })
    const items = (bundle: string) =>
        Array.from({ length: ROWS }, (_, position) => ({
            op: 'insert' as const,
            collection: ITEMS,
            row: { id: newId(), book, bundle, product, quantity: 1.25, position },
        }))
    let last = { id: '', rows: items('') }
    const create = async () => {
        const id = newId()
        const head = { id, book, type: 'bundle', name: `Kit ${id}` }
        const rows = items(id)
        const started = performance.now()
        await ledger.owner.connection.write([
            { op: 'insert', collection: PRODUCTS, row: head },
            ...rows,
        ])
        last = { id, rows }
        return performance.now() - started
    }
    const replace = async () => {
        const rows = items(last.id)
        const started = performance.now()
        await ledger.owner.connection.write([
            ...last.rows.map(({ row }) => ({
                op: 'delete' as const,
                collection: ITEMS,
                id: row.id,
            })),
            ...rows,
        ])
        last = { ...last, rows }
        return performance.now() - started
    }
    return { ledger, writes: { create, replace } }
}

type Write = 'create' | 'replace'

async function passes(settings: Record<string, string>, write: Write) {
    let started: Awaited<ReturnType<typeof world>>
    try {
        started = await world(settings)
        // A replacement needs a bundle
        if (write === 'replace') await started.writes.create()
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

/** The smallest limit at which the write passes, by halves. */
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
    'the saves of a bundle of 50 items',
    { timeout: 540_000 },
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
        for (const write of ['create', 'replace'] as const) {
            for (const limit of Object.keys(LIMITS) as (keyof typeof LIMITS)[]) {
                const found = await margin(limit, write, limit.startsWith('all') ? 5000 : 1000)
                process.stdout.write(
                    `MEASURE ${write}, ${limit}: margin ${found} ms, load ${loadavg()[0]?.toFixed(0)}\n`
                )
            }
        }
    }
)
