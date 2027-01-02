// The cost of a post (M4, M6, M7), of a void, a reversal and a correction (M5), and the time of the save of a draft; the
// results are in docs/v1-measurements.md. It runs only with BOOKS_MEASURE=1. The server gives no CPU time for a
// transaction that passes, so a cost is a margin: the smallest limit of `db.transaction` at which 5 of 5 calls pass, with
// a new server for each limit. MEASURE_ONLY is a list of the cases to run, such as `M4,M7r`. `M7r` is M7 on a server that
// started again on its large tables. MEASURE_ROWS makes the large fixture smaller

import { execFileSync, spawn } from 'node:child_process'
import { existsSync, openSync, renameSync, rmSync, statSync } from 'node:fs'
import { mkdtemp, open, rm } from 'node:fs/promises'
import { loadavg, tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { newId, type Row } from '@ferrobase/client'
import { startServer } from '@ferrobase/client/testing'
import { expect, test, vi } from 'vitest'
import {
    type Draft,
    ENTRIES,
    type Ledger,
    type LineOf,
    type StartServer,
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

/** What a case has before its calls. It gives the function that makes the entry of one call. */
type Fixture = (ledger: Ledger) => Promise<(at: number, set?: Row) => Promise<Draft>>

/** The call that a case measures, on the entry that its fixture made. */
type Action = (ledger: Ledger, made: Draft) => Promise<unknown>

const post: Action = (ledger, made) => ledger.post(made)
const voidIt: Action = (ledger, { id }) => ledger.owner.connection.call('books.voidEntry', { id })
const reverse: Action = (ledger, { id }) =>
    ledger.owner.connection.call('books.reverseEntry', { id, newId: newId(), date: '2030-06-01' })

/**
 * The state that a post leaves, written to the database file: a post of the fixture would run under the limit of the
 * measurement. Its number is far above the numbers that the server gives.
 */
function postByFile(ledger: Ledger, { id }: Draft, at: number) {
    const sequence = 1_000_000 + at
    ledger.open(database => {
        database.exec('BEGIN IMMEDIATE')
        database
            .prepare(
                `UPDATE books_journal_entries SET status = 'posted', number = ?, sequence = ?, number_key = ?,
                     posted_at = ?, revision = revision + 1, seen = revision WHERE id = ?`
            )
            .run(String(sequence), sequence, sequence, Date.now(), id)
        database
            .prepare(
                `UPDATE books_journal_lines SET posted = 1, date = '2030-05-10', currency = 'USD',
                     card_payment = 0, doc_type = 'journal' WHERE entry = ?`
            )
            .run(id)
        database
            .prepare(
                `INSERT INTO books_account_balances
                     (id, book, account, period, month_start, debit_total, credit_total, currency)
                 SELECT '01T' || printf('%020d', ?) || printf('%03d', row_number() OVER ()), book, account,
                     '2030-05', '2030-05-01', sum(debit), sum(credit), 'USD'
                 FROM books_journal_lines WHERE entry = ? GROUP BY account
                 ON CONFLICT (account, period) DO UPDATE SET
                     debit_total = debit_total + excluded.debit_total,
                     credit_total = credit_total + excluded.credit_total`
            )
            .run(at, id)
        database
            .prepare(
                `INSERT INTO books_account_totals (id, book, account, debit_total, credit_total, currency)
                 SELECT '01V' || printf('%020d', ?) || printf('%03d', row_number() OVER ()), book, account,
                     sum(debit), sum(credit), 'USD'
                 FROM books_journal_lines WHERE entry = ? GROUP BY account
                 ON CONFLICT (account) DO UPDATE SET
                     debit_total = debit_total + excluded.debit_total,
                     credit_total = credit_total + excluded.credit_total`
            )
            .run(at, id)
        database.exec('COMMIT')
    })
}

/** The entries of `fixture`, each posted. */
const posted =
    (fixture: Fixture): Fixture =>
    async ledger => {
        const make = await fixture(ledger)
        return async at => {
            const made = await make(at)
            postByFile(ledger, made, at)
            return made
        }
    }

/** A draft that corrects a posted entry of the same lines. Its post voids that entry. */
const corrected =
    (fixture: Fixture): Fixture =>
    async ledger => {
        const make = await fixture(ledger)
        return async at => {
            const original = await make(at)
            postByFile(ledger, original, at)
            return make(at, { replaces: original.id })
        }
    }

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
        return (_at, set) => ledger.draft(linesOf(made, lines, 0), set)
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
        return (_at, set) => ledger.draft(linesOf(accounts, lines, 0), set)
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

// A draft whose lines each name their own customer. The parties are written to the database file: the post reads no
// party, so only the lines must hold them
const ownCustomers =
    (lines: number): Fixture =>
    async ledger => {
        const make = await plain(lines, 50)(ledger)
        ledger.raw(
            `WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i + 1 FROM n WHERE i < ${lines - 1})
             INSERT INTO books_customers (id, book, display_name, name_key, code, sort_key)
             SELECT '01C' || printf('%023d', i), ?, 'C' || i, 'c' || i, 'C' || i, 'c' || i FROM n`,
            ledger.books.main
        )
        return async (at, set) => {
            const made = await make(at, set)
            ledger.raw(
                `UPDATE books_journal_lines SET customer = '01C' || printf('%023d', position - 1) WHERE entry = ?`,
                made.id
            )
            return made
        }
    }

// The same lines with no party stand beside it, for the same load of the machine
test.runIf(runs('M4p'))('M4p: the post with parties', { timeout: 3_600_000 }, async () => {
    await measure('M4p 1000 lines, no party', plain(1000, 50))
    await measure('M4p 1000 lines, 1000 customers', ownCustomers(1000))
})

// Two sides, one server for each, post in turn: a change of the load of the machine goes to both. `PAIRS` is the code
// before a change against the code of now, with `BOOKS_MEASURE_OLD`: a directory with a copy of the app of the old code
// in `app` and its build in `build`. `PAIRSP` is a post with parties against one with none

interface Side {
    name: string
    fixture: Fixture
    from?: StartServer
}

const PAIRS = 40
const MARGIN_PAIRS = 5

function oldBuild(): StartServer {
    const directory = process.env.BOOKS_MEASURE_OLD
    if (directory === undefined) throw new Error('PAIRS needs BOOKS_MEASURE_OLD')
    const app = join(directory, 'app')
    const prebuilt = join(directory, 'build')
    const binary = resolve(import.meta.dirname, '../../../../../ferrobase/ferrobase')
    return (env, settings) => startServer({ app, env, binary, prebuilt, settings })
}

const uptime = () => execFileSync('uptime').toString().trim()

/** The value at a part of the way through the sorted values: 0.5 is the median. */
function quantile(found: readonly number[], part: number) {
    const sorted = [...found].sort((a, b) => a - b)
    const at = (sorted.length - 1) * part
    const below = sorted[Math.floor(at)] as number
    const above = sorted[Math.ceil(at)] as number
    return below + (above - below) * (at - Math.floor(at))
}

/** The medians of the sides, and the ratio of the second one to the first one in each pair. */
function pairsOf(name: string, sides: [Side, Side], found: [number[], number[]]) {
    const ratios = found[1].map((value, at) => value / (found[0][at] as number))
    const [first, second] = sides.map(
        (side, at) => `${side.name} ${quantile(found[at] as number[], 0.5).toFixed(1)} ms`
    )
    const [low, middle, high] = [0.25, 0.5, 0.75].map(part => quantile(ratios, part).toFixed(2))
    process.stdout.write(
        `${name}, ${ratios.length} pairs: ${first}, ${second}, ratio ${middle} (quartiles ${low} to ${high})\n`
    )
}

/** The sides of a pair, the first one changes in each pair. */
const inTurn = (at: number) => (at % 2 === 0 ? ([0, 1] as const) : ([1, 0] as const))

async function wallPairs(name: string, sides: [Side, Side]) {
    const ledgers: Ledger[] = []
    try {
        const drafts: Draft[][] = []
        for (const side of sides) {
            const ledger = await startUnder(undefined, side.from)
            ledgers.push(ledger)
            const make = await side.fixture(ledger)
            const made: Draft[] = []
            for (let at = 0; at < WARM + PAIRS; at++) made.push(await make(at))
            drafts.push(made)
        }
        const found: [number[], number[]] = [[], []]
        for (let at = 0; at < WARM + PAIRS; at++) {
            for (const side of inTurn(at)) {
                const ledger = ledgers[side] as Ledger
                const ms = await timed(() => post(ledger, drafts[side]?.[at] as Draft))
                if (at >= WARM) found[side].push(ms)
            }
        }
        pairsOf(`${name}, wall`, sides, found)
    } finally {
        for (const ledger of ledgers) await ledger.stop()
    }
}

async function marginPairs(name: string, sides: [Side, Side]) {
    const found: [number[], number[]] = [[], []]
    const limits = { limits: limitOf, most: 1000 }
    for (let at = 0; at < MARGIN_PAIRS; at++) {
        for (const side of inTurn(at)) {
            const { fixture, from } = sides[side] as Side
            const ms = Number(await margin(fixture, false, post, limits, from))
            // `at most`: a server does not start under a lower limit
            expect(ms).toBeGreaterThan(0)
            found[side].push(ms)
        }
        say(`${name}, margin pair ${at + 1}: ${found[0][at]} / ${found[1][at]} ms`)
    }
    pairsOf(`${name}, margin`, sides, found)
}

async function measurePairs(name: string, sides: [Side, Side]) {
    process.stdout.write(`${name}: start, ${uptime()}\n`)
    await wallPairs(name, sides)
    await marginPairs(name, sides)
    process.stdout.write(`${name}: end, ${uptime()}\n`)
}

test.runIf(runs('PAIRS'))('PAIRS: old and new code', { timeout: 3_600_000 }, async () => {
    for (const lines of [100, 1000]) {
        const fixture = plain(lines, 50)
        await measurePairs(`PAIRS ${lines} lines`, [
            { name: 'old', fixture, from: oldBuild() },
            { name: 'new', fixture },
        ])
    }
})

test.runIf(runs('PAIRSP'))('PAIRSP: parties and none', { timeout: 3_600_000 }, async () => {
    for (const lines of [100, 1000]) {
        await measurePairs(`PAIRSP ${lines} lines`, [
            { name: 'no party', fixture: plain(lines, 50) },
            { name: `${lines} customers`, fixture: ownCustomers(lines) },
        ])
    }
})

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

/** The log of a server that started again goes to the file of SERVER_LOG, or nowhere. */
const serverLog = () =>
    process.env.SERVER_LOG ? openSync(process.env.SERVER_LOG, 'a') : ('ignore' as const)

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
        { stdio: ['ignore', serverLog(), serverLog()] }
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
        const first = await timed(() =>
            ledger.owner.connection.write([{ op: 'delete', collection: ENTRIES, id: spare.id }], {
                jsonFields: new Set(),
            })
        )
        const wal = statSync(`${data}/db/data.sqlite-wal`, { throwIfNoEntry: false })?.size ?? 0
        say(`  first write after the start: ${first.toFixed(0)} ms, WAL ${wal} bytes`)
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
async function startUnder(settings: Record<string, string> | undefined, from?: StartServer) {
    for (let start = 0; start < 10; start++) {
        try {
            return await startLedger(settings, from)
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
    run: (drafts: Draft[], ledger: Ledger) => Promise<T>,
    from?: StartServer
) {
    const ledger = await startUnder(settings, from)
    let stopSecond: (() => Promise<void>) | undefined
    try {
        // A limit of one hook holds for the writes of the fixture too, and they are not what a case measures
        const drafts: Draft[] = []
        let draft: Awaited<ReturnType<Fixture>>
        try {
            draft = await fixture(ledger)
            for (let at = 0; at < count; at++) drafts.push(await draft(at))
        } catch (error) {
            if (!/in time/.test(String(error))) throw error
            say(`  the fixture passes the limit, after ${drafts.length} drafts`)
            throw new SeedTooSlow()
        }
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

/** The limit of the `beforeCommit` hooks of one collection. */
const beforeCommitOf = (ms: number) => ({ 'serverCode.beforeCommitLimitMs': String(ms) })

type Limits = (ms: number) => Record<string, string>

const passes = (
    fixture: Fixture,
    ms: number,
    again: boolean,
    act: Action,
    limits: Limits = limitOf,
    from?: StartServer
) =>
    withLedger(
        limits(ms),
        fixture,
        again,
        RUNS,
        async (drafts, ledger) => {
            for (const made of drafts) {
                const failed = await act(ledger, made).then(
                    () => null,
                    (error: { code?: string }) => error
                )
                if (failed === null) continue
                // Another error would be read as a high cost
                expect(failed.code).toBe('hook_timeout')
                return false
            }
            return true
        },
        from
    )

/**
 * The smallest limit at which each call passes, by halves, to 1 ms or to 5 %. `at most` is a margin that the search could
 * not go below, because the server does not start there.
 */
async function margin(
    fixture: Fixture,
    again: boolean,
    act: Action,
    { limits, most }: { limits: Limits; most: number } = {
        limits: limitOf,
        most: 1000,
    },
    from?: StartServer
) {
    let failed = 0
    let passed = most
    expect(
        await passes(fixture, passed, again, act, limits, from),
        'at the limit of the server'
    ).toBe(true)
    while (passed - failed > Math.max(1, passed / 20)) {
        const middle = Math.floor((passed + failed) / 2)
        try {
            if (await passes(fixture, middle, again, act, limits, from)) passed = middle
            else failed = middle
        } catch (error) {
            if (!(error instanceof SeedTooSlow)) throw error
            return `at most ${passed}`
        }
    }
    return `${passed}`
}

/** Least, middle and most of the times after the warm calls. */
function spread(found: number[]) {
    const sorted = found.slice(WARM).sort((a, b) => a - b)
    const ms = (at: number) => sorted.at(at)?.toFixed(0)
    return `${ms(0)} / ${ms(TIMED / 2)} / ${ms(-1)}`
}

async function timed(run: () => Promise<unknown>) {
    const started = performance.now()
    await run()
    return performance.now() - started
}

/** The time of the call, on a server with its own limits. */
const times = (fixture: Fixture, again: boolean, act: Action) =>
    withLedger(undefined, fixture, again, WARM + TIMED, async (drafts, ledger) => {
        const found: number[] = []
        for (const made of drafts) found.push(await timed(() => act(ledger, made)))
        return spread(found)
    })

/** The time of the save of a draft and of the read of its revision, on a server with its own limits. */
async function saveTimes(fixture: Fixture) {
    const ledger = await startUnder(undefined)
    try {
        const make = await fixture(ledger)
        const found: number[] = []
        for (let at = 0; at < WARM + TIMED; at++) found.push(await timed(() => make(at)))
        return spread(found)
    } finally {
        await ledger.stop()
    }
}

async function measure(name: string, fixture: Fixture, again = false, act = post) {
    say(`${name}: wall ms ${await times(fixture, again, act)}`)
    say(`${name}: margin ${await margin(fixture, again, act)} ms`)
}

/** The void, the reversal and the correction of an entry of `fixture`. */
async function measureUndo(name: string, fixture: Fixture) {
    await measure(`${name}: void`, posted(fixture), false, voidIt)
    await measure(`${name}: reverse`, posted(fixture), false, reverse)
    await measure(`${name}: correct`, corrected(fixture), false, post)
}

test.runIf(runs('M4'))('M4: the post', { timeout: 3_600_000 }, async () => {
    for (const accounts of [50, 500]) {
        for (const lines of [2, 100, 1000]) {
            await measure(`M4 ${lines} lines, ${accounts} accounts`, plain(lines, accounts))
        }
    }
})

test.runIf(runs('M5'))('M5: void, reverse and correct', { timeout: 3_600_000 }, async () => {
    for (const lines of [2, 100, 1000]) {
        await measureUndo(`M5 ${lines} lines, 50 accounts`, plain(lines, 50))
    }
})

// The check of a void reads the lines in `beforeCommit`: 100 ms for one collection, so 16 ms here
test.runIf(runs('M5h'))('M5h: the hooks of a void', { timeout: 3_600_000 }, async () => {
    // 100 is the limit of the server by default
    const only = { limits: beforeCommitOf, most: 100 }
    say(`M5h ${await times(posted(plain(1000, 50)), false, voidIt)} wall ms of a void`)
    const cases: [string, Fixture, Action][] = [
        ['void', posted(plain(1000, 50)), voidIt],
        ['correct', corrected(plain(1000, 50)), post],
        ['void, 500,000 in the table', posted(manyRows(1000)), voidIt],
        ['correct, 500,000 in the table', corrected(manyRows(1000)), post],
    ]
    for (const [name, fixture, act] of cases) {
        say(`M5h ${name}: beforeCommit margin ${await margin(fixture, false, act, only)} ms`)
    }
})

/** A draft with one line on each of 1,000 accounts, on the state that `before` made. */
const openingOn =
    (before: Fixture): Fixture =>
    async ledger => {
        await before(ledger)
        const accounts = await accountsOf(ledger, 1000)
        return (_at, set) => ledger.draft(linesOf(accounts, 1000, 0), set)
    }

// A book has one opening entry, so each draft becomes it directly before its post, by SQL, and the one before it stops
// being it
const postOpening: Action = (ledger, made) => {
    ledger.raw(
        `UPDATE books_journal_entries SET origin = 'manual', opening_key = NULL
         WHERE origin = 'opening_balance'`
    )
    ledger.raw(
        `UPDATE books_journal_entries SET origin = 'opening_balance', opening_key = book WHERE id = ?`,
        made.id
    )
    return ledger.post(made)
}

test.runIf(runs('M8'))('M8: the post of an opening entry', { timeout: 3_600_000 }, async () => {
    await measure('M8 empty', openingOn(plain(2, 1)), false, postOpening)
    await measure('M8 500,000 in the table', openingOn(manyRows(2)), false, postOpening)
})

// No restart: the statistics of the server are those of its start, when each table was small
test.runIf(runs('M5b'))('M5b: the same with 500,000 lines', { timeout: 3_600_000 }, async () => {
    for (const lines of [2, 100, 1000]) {
        await measureUndo(`M5b ${lines} lines, 500,000 in the table`, manyRows(lines))
    }
})

test.runIf(runs('S'))('S: the save of a draft', { timeout: 3_600_000 }, async () => {
    for (const lines of [2, 100, 1000]) {
        say(`S ${lines} lines, empty: wall ms ${await saveTimes(plain(lines, 50))}`)
        say(`S ${lines} lines, 500,000 in the table: wall ms ${await saveTimes(manyRows(lines))}`)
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

/**
 * Samples the disk and the processor of the machine while `run` runs: the time of a write of 4 KB with `fsync`, and the
 * time of a fixed loop. It gives the most of each, of the samples that overlap a span.
 */
async function probed<T>(run: (most: (from: number, to: number) => string) => Promise<T>) {
    const directory = await mkdtemp(join(tmpdir(), 'books-probe-'))
    const file = await open(join(directory, 'probe'), 'w')
    const samples: { from: number; to: number; disk: boolean; ms: number }[] = []
    const block = Buffer.alloc(4096, 1)
    let isRunning = true
    const sample = async (disk: boolean, work: () => unknown) => {
        const from = performance.now()
        await work()
        const to = performance.now()
        samples.push({ from, to, disk, ms: to - from })
    }
    const loop = (async () => {
        while (isRunning) {
            await sample(true, async () => {
                await file.write(block, 0, block.length, 0)
                await file.sync()
            })
            await sample(false, () => {
                let sum = 0
                for (let at = 0; at < 1_000_000; at++) sum = (sum + at) % 65_521
                return sum
            })
            await new Promise(resolve => setTimeout(resolve, 5))
        }
    })()
    const most = (from: number, to: number) =>
        [true, false]
            .map(disk => {
                const over = samples.filter(s => s.disk === disk && s.to >= from && s.from <= to)
                return Math.max(0, ...over.map(s => s.ms)).toFixed(0)
            })
            .join('/')
    try {
        return await run(most)
    } finally {
        isRunning = false
        await loop
        await file.close()
        await rm(directory, { recursive: true, force: true })
    }
}

// The wall time of each post of a server that started again, one time for each start: a slow start shows as a slow run.
// Beside each time: the most of the `fsync` and of the loop of the probe during the post
test.runIf(runs('W'))('W: the posts after a start', { timeout: 3_600_000 }, async () => {
    for (let start = 0; start < 20; start++) {
        const count = WARM + TIMED
        await withLedger(undefined, manyRows(100), true, count, (drafts, ledger) =>
            probed(async most => {
                const found: string[] = []
                for (const made of drafts) {
                    const from = performance.now()
                    await ledger.post(made)
                    const to = performance.now()
                    found.push(`${(to - from).toFixed(0)}[${most(from, to)}]`)
                }
                say(`W start ${start}: post[fsync/loop] ms ${found.join(' ')}`)
            })
        )
    }
})

test.runIf(runs('M7r'))('M7r: the same, started again', { timeout: 3_600_000 }, async () => {
    for (const lines of [2, 100, 1000]) {
        await measure(`M7r ${lines} lines, 500,000 in the table`, manyRows(lines), true)
    }
})
