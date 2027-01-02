// The cost of the write of a draft with 1,000 lines. It runs only with BOOKS_MEASURE=1. The server gives no CPU time for
// a hook that passes, so a cost is a margin: the smallest limit at which 5 of 5 writes pass

import { loadavg } from 'node:os'
import { connect, newId } from '@ferrobase/client'
import { rows, startCoreServer, type TestServer } from '@tinycld/core/server-test-helpers'
import { expect, test, vi } from 'vitest'
import { OWNER, TEST_ENV } from '../test-books'
import { accountRow, lineRow } from '../test-ledger'
import { customerRow } from '../test-masters'

const LINES = 1000
const RUNS = 5

const LIMITS = {
    'beforeCommit of one collection (default 100)': (ms: number) => ({
        'serverCode.beforeCommitLimitMs': String(ms),
    }),
    'all hooks of the write (default 5000)': (ms: number) => ({
        'serverCode.transactionHookLimitMs': String(ms),
        'serverCode.hookWallLimitMs': String(Math.max(ms, 20_000)),
    }),
}

/** `ownParties`: each line names its own customer, so the write reads 1,000 parties. */
async function writer(server: TestServer, ownParties: boolean) {
    const { id, token } = await server.signInAs(OWNER)
    const url = `${server.url.replace(/^http/, 'ws')}/ws`
    const owner = { id, connection: connect({ url, auth: () => token }) }
    await vi.waitFor(() => expect(owner.connection.status()).toBe('open'), { timeout: 5_000 })
    const found = await rows(owner, 'books/books')
    const book = String(found.find(row => row.slug === 'main')?.id)
    const accounts: string[] = []
    for (let at = 0; at < 50; at++) {
        const name = `Account ${newId()}`
        const row = accountRow(book, { name, name_key: `:${name}`, full_name: name })
        accounts.push((await server.records.create('books/accounts', row)).id)
    }
    const customers: string[] = []
    for (let at = 0; ownParties && at < LINES; at++) {
        customers.push((await server.records.create('books/customers', customerRow(book))).id)
    }
    const write = async () => {
        const entry = {
            id: newId(),
            book,
            date: '2030-05-10',
            doc_type: 'journal',
            origin: 'manual',
        }
        const lines = Array.from({ length: LINES }, (_, at) =>
            lineRow(book, entry.id, accounts[at % 50] as string, {
                position: at + 1,
                memo: 'Office supplies May',
                ...(ownParties ? { customer: customers[at] } : {}),
            })
        )
        const started = performance.now()
        await owner.connection.write([
            { op: 'insert', collection: 'books/journal_entries', row: entry },
            ...lines.map(row => ({
                op: 'insert' as const,
                collection: 'books/journal_lines',
                row,
            })),
        ])
        return performance.now() - started
    }
    return { write, end: () => owner.connection.close() }
}

async function withServer<T>(
    settings: Record<string, string>,
    ownParties: boolean,
    run: (write: () => Promise<number>) => Promise<T>
) {
    const server = await startCoreServer(TEST_ENV, settings)
    try {
        const { write, end } = await writer(server, ownParties)
        try {
            return await run(write)
        } finally {
            end()
        }
    } finally {
        await server.stop()
    }
}

const passes = (settings: Record<string, string>, ownParties: boolean) =>
    withServer(settings, ownParties, async write => {
        for (let run = 0; run < RUNS; run++) {
            if (
                !(await write().then(
                    () => true,
                    () => false
                ))
            )
                return false
        }
        return true
    })

/** The smallest limit at which each write passes, by halves. */
async function margin(limit: keyof typeof LIMITS, most: number, ownParties: boolean) {
    let failed = 0
    let passed = most
    expect(await passes(LIMITS[limit](passed), ownParties), `${limit} at ${most} ms`).toBe(true)
    while (passed - failed > Math.max(1, passed / 20)) {
        const middle = Math.floor((passed + failed) / 2)
        if (await passes(LIMITS[limit](middle), ownParties)) passed = middle
        else failed = middle
    }
    return passed
}

test.runIf(process.env.BOOKS_MEASURE === '1').each([
    ['no party', false],
    ['1,000 customers', true],
])('the write of a draft with 1,000 lines, %s', { timeout: 900_000 }, async (_name, ownParties) => {
    const wall = await withServer({}, ownParties, async write => {
        for (let warm = 0; warm < 3; warm++) await write()
        const times: number[] = []
        for (let run = 0; run < 20; run++) times.push(await write())
        return times.sort((a, b) => a - b)
    })
    process.stdout.write(
        `wall ms: middle ${wall[10]?.toFixed(0)}, most ${wall.at(-1)?.toFixed(0)}, load ${loadavg()[0]?.toFixed(1)}\n`
    )
    for (const [limit, most] of [
        ['beforeCommit of one collection (default 100)', 100],
        ['all hooks of the write (default 5000)', 5000],
    ] as const) {
        process.stdout.write(
            `${limit}: margin ${await margin(limit, most, ownParties)} ms, load ${loadavg()[0]?.toFixed(1)}\n`
        )
    }
})
