// The cost of the rebuild of the balances (M8); the results are in docs/v1-measurements.md. It runs only with
// BOOKS_MEASURE=1. The server gives no CPU time for a transaction that passes, so a cost is a margin: the smallest limit
// of `db.transaction` at which 5 of 5 runs end `done`, with a new server for each limit. The fixture is written to the
// database file, so the statistics of the server are those of its start, when each table was small (G215)

import { execFileSync } from 'node:child_process'
import { expect, test } from 'vitest'
import { REPAIR_TOTALS_KEPT } from '../../shared/messages'
import { type Ledger, startLedger } from '../../tests/ledger-world'

const RUNS = 5
const TIMED = 20
const WARM = 3
const ACCOUNTS = 100
const LINES_OF_ENTRY = 100
/** The limit of `db.transaction` of the server */
const SERVER_MS = 1000

const ONLY = process.env.MEASURE_ONLY?.split(',')
const runs = (name: string) =>
    process.env.BOOKS_MEASURE === '1' && (ONLY === undefined || ONLY.includes(name))

const uptime = () => execFileSync('uptime').toString().trim()
const say = (text: string) => process.stdout.write(`${text}\n`)

interface Shape {
    months: number
    linesOfMonth: number
    /** `ACCOUNTS` when it is not given */
    accounts?: number
}

const periodOf = (at: number) =>
    `${2018 + Math.floor(at / 12)}-${String(1 + (at % 12)).padStart(2, '0')}`

async function fill(ledger: Ledger, { months, linesOfMonth, accounts: count = ACCOUNTS }: Shape) {
    const accounts: string[] = []
    for (let at = 0; at < count; at++) accounts.push(await ledger.account('bank'))
    const list = JSON.stringify(accounts)
    const book = ledger.books.main
    const entries = linesOfMonth / LINES_OF_ENTRY
    const periods = JSON.stringify(Array.from({ length: months }, (_, at) => periodOf(at)))
    ledger.open(database => {
        database.exec('BEGIN IMMEDIATE')
        database
            .prepare(
                `WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i + 1 FROM n WHERE i < ${months * entries - 1})
                 INSERT INTO books_journal_entries
                     (id, book, date, status, doc_type, origin, total, currency, card_payment)
                 SELECT '01J' || printf('%023d', i), ?, json_extract(?, '$[' || (i / ${entries}) || ']') || '-15',
                     'posted', 'journal', 'manual', ${(LINES_OF_ENTRY / 2) * 100}, 'USD', 0 FROM n`
            )
            .run(book, periods)
        database
            .prepare(
                `WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i + 1 FROM n WHERE i < ${months * linesOfMonth - 1})
                 INSERT INTO books_journal_lines
                     (id, book, entry, account, debit, credit, position, posted, date, currency, card_payment, doc_type)
                 SELECT '01K' || printf('%023d', i), ?, '01J' || printf('%023d', i / ${LINES_OF_ENTRY}),
                     json_extract(?, '$[' || (i % ${count}) || ']'),
                     CASE WHEN i % 2 = 0 THEN 100 ELSE 0 END, CASE WHEN i % 2 = 1 THEN 100 ELSE 0 END,
                     i % ${LINES_OF_ENTRY}, 1, json_extract(?, '$[' || (i / ${linesOfMonth}) || ']') || '-15', 'USD',
                     0, 'journal' FROM n`
            )
            .run(book, list, periods)
        database
            .prepare(
                `INSERT INTO books_account_balances
                     (id, book, account, period, month_start, debit_total, credit_total, currency)
                 SELECT '01M' || printf('%023d', row_number() OVER ()), book, account, substr(date, 1, 7),
                     substr(date, 1, 7) || '-01', sum(debit), sum(credit), 'USD'
                 FROM books_journal_lines WHERE posted = 1 GROUP BY account, substr(date, 1, 7)`
            )
            .run()
        database.exec(
            `INSERT INTO books_account_totals (id, book, account, debit_total, credit_total, currency)
             SELECT '01N' || printf('%023d', row_number() OVER ()), book, account,
                 sum(debit_total), sum(credit_total), 'USD'
             FROM books_account_balances GROUP BY account`
        )
        database.exec('COMMIT')
    })
}

/** Each month row and total is wrong, so a run writes each of them. */
const damage = (ledger: Ledger) => {
    ledger.raw('UPDATE books_account_balances SET debit_total = debit_total + 1')
    ledger.raw('UPDATE books_account_totals SET debit_total = debit_total + 1')
}

interface Run {
    ms: number
    state: string
    messages: string[]
    fixed: number
}

async function rebuild(ledger: Ledger): Promise<Run> {
    const started = performance.now()
    const answer = await ledger.owner.connection.call('books.rebuildBalances', {
        book: ledger.books.main,
    })
    await ledger.server.jobs.idle()
    const ms = performance.now() - started
    const { run } = answer as { run: string }
    const row = await ledger.server.records.get('books/repair_runs', run)
    const report = row?.report as unknown as { failures: { message: string }[] }
    return {
        ms,
        state: String(row?.state),
        messages: report.failures.map(failure => failure.message),
        fixed: Number(row?.fixed),
    }
}

async function withLedger<T>(
    settings: Record<string, string> | undefined,
    shape: Shape,
    run: (ledger: Ledger) => Promise<T>
) {
    // The limit is a limit of the seed too, which the server runs at its start: a low one fails on some starts only
    let ledger: Ledger | undefined
    for (let start = 0; ledger === undefined; start++) {
        ledger = await startLedger(settings).catch(error => {
            if (start >= 10) throw error
            return undefined
        })
    }
    try {
        await fill(ledger, shape)
        return await run(ledger)
    } finally {
        await ledger.stop()
    }
}

const limitOf = (ms: number) => ({
    'serverCode.transactionLimitMs': String(ms),
    'serverCode.transactionWallLimitMs': String(Math.max(ms, 20_000)),
})

const passes = (shape: Shape, ms: number) =>
    withLedger(limitOf(ms), shape, async ledger => {
        for (let n = 0; n < RUNS; n++) {
            damage(ledger)
            // A limit that the start of a run does not pass is not the limit of a step
            const found = await rebuild(ledger).catch((error: { code?: string }) => {
                expect(error.code).toBe('hook_timeout')
                return null
            })
            if (found === null || found.state !== 'done') {
                // Another reason would be read as a high cost
                const why = (found?.messages ?? []).filter(said => said !== REPAIR_TOTALS_KEPT)
                for (const message of why) expect(message).toContain('too long')
                return false
            }
        }
        return true
    })

/** The smallest limit at which each run ends done, by halves, to 1 ms or to 5 %. */
async function margin(shape: Shape) {
    let failed = 0
    let passed = SERVER_MS
    // A result of the measure, not a fault of it
    if (!(await passes(shape, passed))) return `above ${SERVER_MS}`
    while (passed - failed > Math.max(1, passed / 20)) {
        const middle = Math.floor((passed + failed) / 2)
        if (await passes(shape, middle)) passed = middle
        else failed = middle
    }
    return passed
}

/** Least, middle and most of the times after the warm runs. */
const times = (shape: Shape, isDamaged: boolean, timed = TIMED) =>
    withLedger(undefined, shape, async ledger => {
        const found: number[] = []
        for (let n = 0; n < WARM + timed; n++) {
            if (isDamaged) damage(ledger)
            const run = await rebuild(ledger)
            expect(run.state).toBe('done')
            found.push(run.ms)
        }
        const sorted = found.slice(WARM).sort((a, b) => a - b)
        const ms = (at: number) => sorted.at(at)?.toFixed(0)
        return `${ms(0)} / ${ms(Math.floor(timed / 2))} / ${ms(-1)}`
    })

async function measure(name: string, shape: Shape, timed = TIMED) {
    say(`${name}: before: ${uptime()}`)
    say(`${name}: wall ms of a run, rows right: ${await times(shape, false, timed)}`)
    say(`${name}: after: ${uptime()}`)
    say(`${name}: wall ms of a run, each row wrong: ${await times(shape, true, timed)}`)
    say(`${name}: after: ${uptime()}`)
    say(`${name}: margin of the longest transaction ${await margin(shape)} ms`)
    say(`${name}: after: ${uptime()}`)
}

// A run of one month is the step of the month and the step of the totals
test.runIf(runs('M8m'))('M8: one month', { timeout: 3_600_000 }, async () => {
    for (const linesOfMonth of [4200, 42_000]) {
        await measure(`M8 one month of ${linesOfMonth} lines`, { months: 1, linesOfMonth })
    }
})

test.runIf(runs('M8l'))('M8: a large month and a large chart', { timeout: 3_600_000 }, async () => {
    for (const linesOfMonth of [84_000, 126_000]) {
        await measure(`M8 one month of ${linesOfMonth} lines`, { months: 1, linesOfMonth }, 5)
    }
    await measure('M8 2000 accounts', { months: 1, linesOfMonth: 4200, accounts: 2000 }, 5)
})

test.runIf(runs('M8j'))('M8: the whole job', { timeout: 3_600_000 }, async () => {
    await measure('M8 10 years of 4200 lines', { months: 120, linesOfMonth: 4200 }, 5)
    await measure('M8 1 year of 42000 lines', { months: 12, linesOfMonth: 42_000 }, 5)
})
