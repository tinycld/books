// The cost of a post (M4, M6, M7; the results are in docs/v1-measurements.md). It runs only with BOOKS_MEASURE=1. The
// server gives no CPU time for a transaction that passes, so a cost is a margin: the smallest limit of `db.transaction`
// at which 5 of 5 posts pass, with a new server for each limit. MEASURE_ONLY is a list of the cases to run, such as
// `M4,M7r`. `M7r` is M7 on a server that started again on its large tables. MEASURE_ROWS makes the large fixture smaller

import { execFileSync, spawn } from 'node:child_process'
import { existsSync, renameSync, rmSync } from 'node:fs'
import { loadavg } from 'node:os'
import { dirname } from 'node:path'
import { expect, test, vi } from 'vitest'
import {
    type Draft,
    ENTRIES,
    type Ledger,
    type LineOf,
    startLedger,
} from '../../tests/ledger-world'

const RUNS = 5
const TIMED = 20
const WARM = 3
const LOG_ROWS = Number(process.env.MEASURE_ROWS ?? 500_000)

const ONLY = process.env.MEASURE_ONLY?.split(',')
const runs = (name: string) =>
    process.env.BOOKS_MEASURE === '1' && (ONLY === undefined || ONLY.includes(name))

const say = (text: string) => process.stdout.write(`${text}, load ${loadavg()[0]?.toFixed(1)}\n`)

const limitOf = (ms: number) => ({
    'serverCode.transactionLimitMs': String(ms),
    'serverCode.transactionWallLimitMs': String(Math.max(ms, 20_000)),
})

/** What a case has before its posts. It gives the function that makes one draft for a post. */
type Fixture = (ledger: Ledger) => Promise<(at: number) => Promise<Draft>>

function linesOf(accounts: readonly string[], count: number, first: number): LineOf[] {
    return Array.from({ length: count }, (_, at) => {
        const account = accounts[(first + at) % accounts.length] as string
        return at % 2 === 0 ? [account, 100, 0] : [account, 0, 100]
    })
}

async function accountsOf(ledger: Ledger, count: number) {
    const made: string[] = []
    for (let at = 0; at < count; at++) made.push(await ledger.account('bank'))
    return made
}

const plain =
    (lines: number, accounts: number): Fixture =>
    async ledger => {
        const made = await accountsOf(ledger, accounts)
        return () => ledger.draft(linesOf(made, lines, 0))
    }

// 100 accounts and 10 years of posted lines, with their month rows and totals. It is written to the database file, as
// the statistics of the server are then those of its start, when each table was small (G215)
const manyRows =
    (lines: number): Fixture =>
    async ledger => {
        const accounts = await accountsOf(ledger, 100)
        const list = JSON.stringify(accounts)
        const book = ledger.books.main
        const started = performance.now()
        ledger.open(database => {
            database.exec('BEGIN IMMEDIATE')
            database
                .prepare(
                    `WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i + 1 FROM n WHERE i < ${LOG_ROWS / 100 - 1})
                     INSERT INTO books_journal_entries (id, book, date, status, doc_type, origin, total, currency)
                     SELECT '01J' || printf('%023d', i), ?,
                         printf('%d-%02d-15', 2018 + i % 10, 1 + (i / 10) % 12),
                         'posted', 'journal', 'manual', 5000, 'USD' FROM n`
                )
                .run(book)
            database
                .prepare(
                    `WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i + 1 FROM n WHERE i < ${LOG_ROWS - 1})
                     INSERT INTO books_journal_lines
                         (id, book, entry, account, debit, credit, position, posted, date, currency, doc_type)
                     SELECT '01K' || printf('%023d', i), ?, '01J' || printf('%023d', i / 100),
                         json_extract(?, '$[' || (i % 100) || ']'),
                         CASE WHEN i % 2 = 0 THEN 100 ELSE 0 END, CASE WHEN i % 2 = 1 THEN 100 ELSE 0 END,
                         i % 100, 1,
                         printf('%d-%02d-15', 2018 + (i / 100) % 10, 1 + (i / 1000) % 12), 'USD', 'journal' FROM n`
                )
                .run(book, list)
            database
                .prepare(
                    `INSERT INTO books_account_balances
                         (id, book, account, period, month_start, debit_total, credit_total, currency)
                     SELECT '01M' || printf('%023d', row_number() OVER ()), book, account, substr(date, 1, 7),
                         substr(date, 1, 7) || '-01', sum(debit), sum(credit), 'USD'
                     FROM books_journal_lines WHERE book = ? AND posted = 1
                     GROUP BY account, substr(date, 1, 7)`
                )
                .run(book)
            database
                .prepare(
                    `INSERT INTO books_account_totals (id, book, account, debit_total, credit_total, currency)
                     SELECT '01N' || printf('%023d', row_number() OVER ()), book, account,
                         sum(debit_total), sum(credit_total), 'USD'
                     FROM books_account_balances WHERE book = ? GROUP BY account`
                )
                .run(book)
            database.exec('COMMIT')
        })
        say(`  fixture of ${LOG_ROWS} lines: ${(performance.now() - started).toFixed(0)} ms`)
        return () => ledger.draft(linesOf(accounts, lines, 0))
    }

// The rows that 24 posts of 100 lines on 50 accounts in 24 months leave. They are written to the database file: a
// post of the fixture would run under the limit of the measurement
const manyMonths: Fixture = async ledger => {
    const accounts = await accountsOf(ledger, 50)
    const list = JSON.stringify(accounts)
    ledger.raw(
        `WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i + 1 FROM n WHERE i < 1199)
         INSERT INTO books_account_balances
             (id, book, account, period, month_start, debit_total, credit_total, currency)
         SELECT '01R' || printf('%023d', i), ?, json_extract(?, '$[' || (i % 50) || ']'),
             printf('%d-%02d', 2028 + i / 600, 1 + (i / 50) % 12),
             printf('%d-%02d-01', 2028 + i / 600, 1 + (i / 50) % 12), 200, 200, 'USD' FROM n`,
        ledger.books.main,
        list
    )
    ledger.raw(
        `INSERT INTO books_account_totals (id, book, account, debit_total, credit_total, currency)
         SELECT '01S' || printf('%023d', row_number() OVER ()), book, account,
             sum(debit_total), sum(credit_total), 'USD'
         FROM books_account_balances WHERE book = ? GROUP BY account`,
        ledger.books.main
    )
    return () => ledger.draft(linesOf(accounts, 100, 0))
}

// A month that has the rows of 5,000 other accounts. The accounts themselves are not there: a post reads only the rows
// of its own accounts
const wideMonth: Fixture = async ledger => {
    const accounts = await accountsOf(ledger, 50)
    ledger.open(database => {
        database.exec('PRAGMA foreign_keys = OFF')
        database
            .prepare(
                `WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i + 1 FROM n WHERE i < 4999)
                 INSERT INTO books_account_balances
                     (id, book, account, period, month_start, debit_total, credit_total, currency)
                 SELECT '01P' || printf('%023d', i), ?, '01Q' || printf('%023d', i), '2030-05', '2030-05-01',
                     1, 1, 'USD' FROM n`
            )
            .run(ledger.books.main)
    })
    return () => ledger.draft(linesOf(accounts, 100, 0), { date: '2030-05-10' })
}

/**
 * Starts the server again on its database, so that its statistics are those of the large tables (G215). The harness
 * cannot do this: its server removes its directory at an orderly stop. So the server of this run is stopped, and `serve`
 * starts on the directory with the same arguments and port. The clients connect again.
 */
async function restart(ledger: Ledger, spare: Draft) {
    const command = execFileSync('ps', ['-ww', '-o', 'command=', '-p', String(ledger.server.pid)])
    const [binary, mode, ...args] = command.toString().trim().split(' ')
    if (binary === undefined || mode !== 'test-server') throw new Error('not the server of the run')
    const url = new URL(ledger.server.url)
    // A stop that is not orderly gives the database a new id, and each token ends with the old one. So the directory
    // gets another name first, which the orderly stop does not remove
    const directory = dirname(dirname(ledger.database))
    const data = `${directory}-again`
    renameSync(directory, data)
    process.kill(ledger.server.pid, 'SIGTERM')
    await vi.waitFor(() => expect(() => process.kill(ledger.server.pid, 0)).toThrow(), {
        timeout: 60_000,
    })
    expect(existsSync(data), 'the database of the run').toBe(true)

    const envAt = args.indexOf('--env')
    if (envAt >= 0) args.splice(envAt, 2, '--set', `seed.env=${args[envAt + 1]}`)
    const child = spawn(
        binary,
        [
            'serve',
            // The `test.` settings are of `test-server` only
            ...args.filter((arg, at) => !`${arg}${args[at + 1]}`.match(/^(--set)?test\./)),
            '--data',
            data,
            '--port',
            url.port,
            '--public-url',
            url.origin,
        ],
        { stdio: ['ignore', 'ignore', 'inherit'] }
    )
    const exited = new Promise(resolve => child.once('exit', resolve))
    const stop = async () => {
        child.kill('SIGTERM')
        await exited
        rmSync(data, { recursive: true, force: true })
    }
    try {
        await vi.waitFor(() => expect(ledger.owner.connection.status()).toBe('open'), {
            timeout: 60_000,
        })
        // The server makes its statistics before its first write. The control routes of the harness are gone, so a
        // client makes it
        await ledger.owner.connection.write([{ op: 'delete', collection: ENTRIES, id: spare.id }], {
            jsonFields: new Set(),
        })
    } catch (error) {
        await stop()
        throw error
    }
    return stop
}

class SeedTooSlow extends Error {}

/**
 * The limit of a measurement is a limit of the seed too, which the server runs at its start. A seed that passes a low
 * limit on some starts only is started again. A limit under which it does not start cannot be measured.
 */
async function startUnder(settings: Record<string, string> | undefined) {
    for (let start = 0; start < 10; start++) {
        try {
            return await startLedger(settings)
        } catch (error) {
            const text = String(error)
            const isLimit = /seed(_job)?_failed/.test(text) && /hook_timeout|in time/.test(text)
            if (!isLimit) throw error
        }
    }
    throw new SeedTooSlow()
}

async function withLedger<T>(
    settings: Record<string, string> | undefined,
    fixture: Fixture,
    again: boolean,
    count: number,
    run: (drafts: Draft[], ledger: Ledger) => Promise<T>
) {
    const ledger = await startUnder(settings)
    let stopSecond: (() => Promise<void>) | undefined
    try {
        const draft = await fixture(ledger)
        const drafts: Draft[] = []
        for (let at = 0; at < count; at++) drafts.push(await draft(at))
        if (again) stopSecond = await restart(ledger, await draft(count))
        return await run(drafts, ledger)
    } finally {
        // After a restart the first server has stopped already. An error of that `stop` would take the place of the error
        // of the run
        await ledger.stop().catch(error => {
            if (!again) throw error
            say(`  stop of the first server: ${String(error).split('\n')[0]}`)
        })
        await stopSecond?.()
    }
}

const passes = (fixture: Fixture, ms: number, again: boolean) =>
    withLedger(limitOf(ms), fixture, again, RUNS, async (drafts, ledger) => {
        for (const made of drafts) {
            const failed = await ledger.post(made).then(
                () => null,
                (error: { code?: string }) => error
            )
            if (failed === null) continue
            // Another error would be read as a high cost
            expect(failed.code).toBe('hook_timeout')
            return false
        }
        return true
    })

/**
 * The smallest limit at which each post passes, by halves, to 1 ms or to 5 %. `at most` is a margin that the search could
 * not go below, because the server does not start there.
 */
async function margin(fixture: Fixture, again: boolean) {
    let failed = 0
    let passed = 1000
    expect(await passes(fixture, passed, again), 'at the limit of the server').toBe(true)
    while (passed - failed > Math.max(1, passed / 20)) {
        const middle = Math.floor((passed + failed) / 2)
        try {
            if (await passes(fixture, middle, again)) passed = middle
            else failed = middle
        } catch (error) {
            if (!(error instanceof SeedTooSlow)) throw error
            return `at most ${passed}`
        }
    }
    return `${passed}`
}

/** The time of the call of a post, on a server with its own limits. */
const times = (fixture: Fixture, again: boolean) =>
    withLedger(undefined, fixture, again, WARM + TIMED, async (drafts, ledger) => {
        const found: number[] = []
        for (const made of drafts) {
            const started = performance.now()
            await ledger.post(made)
            found.push(performance.now() - started)
        }
        const sorted = found.slice(WARM).sort((a, b) => a - b)
        const ms = (at: number) => sorted.at(at)?.toFixed(0)
        return `${ms(0)} / ${ms(TIMED / 2)} / ${ms(-1)}`
    })

async function measure(name: string, fixture: Fixture, again = false) {
    say(`${name}: wall ms ${await times(fixture, again)}`)
    say(`${name}: margin ${await margin(fixture, again)} ms`)
}

test.runIf(runs('M4'))('M4: the post', { timeout: 3_600_000 }, async () => {
    for (const accounts of [50, 500]) {
        for (const lines of [2, 100, 1000]) {
            await measure(`M4 ${lines} lines, ${accounts} accounts`, plain(lines, accounts))
        }
    }
})

test.runIf(runs('M6'))('M6: the post with several months', { timeout: 3_600_000 }, async () => {
    await measure('M6 100 lines after 24 months', manyMonths)
    await measure('M6 100 lines into a month of 5,000 rows', wideMonth)
})

test.runIf(runs('M7'))('M7: the post with 500,000 lines', { timeout: 3_600_000 }, async () => {
    for (const lines of [2, 100, 1000]) {
        await measure(`M7 ${lines} lines, 500,000 in the table`, manyRows(lines))
    }
})

test.runIf(runs('M7r'))('M7r: the same, started again', { timeout: 3_600_000 }, async () => {
    for (const lines of [2, 100, 1000]) {
        await measure(`M7r ${lines} lines, 500,000 in the table`, manyRows(lines), true)
    }
})
