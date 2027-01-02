// The times of the reports on the large book, and the sums that must agree there. It runs only with
// BOOKS_REPORTS_SPEED=1, by hand: it is no job of the CI. Each number has the load of the machine beside it.
// BOOKS_REPORTS_ROWS makes the book smaller. The results are in docs/v1-measurements.md.
//
// Two cases. A server that starts with the large book (environment `test-books-large`) has the statistics of large
// tables, and the bars are for it. A server that starts on empty tables and then gets the lines keeps the statistics of
// small ones (G215): its times are only printed

import { execFileSync } from 'node:child_process'
import { loadavg } from 'node:os'
import { DatabaseSync } from 'node:sqlite'
import { newId } from '@ferrobase/client'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { noDrifts } from '../shared/repair-report'
import { checkBook, startWithDatabase } from '../tests/ledger-world'
import { type RunAnswer, reportCalls } from '../tests/report-calls'
import { type AccountTruth, csvRows, wrongIn, xlsxRows } from '../tests/report-files'
import { balanceSheet } from './reports/balance-sheet'
import { generalLedger } from './reports/general-ledger'
import {
    FIRST_YEAR,
    LARGE_CHART,
    LARGE_ENV,
    LINES_OF_AN_ENTRY,
    RETAINED_EARNINGS,
    writeLargeBook,
} from './reports/large-book'
import { TEST_ENV } from './test-books'

const ON = process.env.BOOKS_REPORTS_SPEED === '1'
const ROWS = Number(process.env.BOOKS_REPORTS_ROWS ?? 500_000)
const WARM = 2
const RUNS = 5
/** The last day of the last year of the large book. */
const TODAY = '2026-12-31'

const say = (text: string) => process.stdout.write(`${text}, load ${loadavg()[0]?.toFixed(1)}\n`)

const year = { period: { from: '2026-01-01', to: TODAY } }
const CASES = [
    {
        name: 'General Ledger, one month',
        spec: generalLedger.spec as object,
        params: { period: { from: '2026-12-01', to: TODAY } },
        bar: 1000,
    },
    {
        name: 'General Ledger, one year',
        spec: generalLedger.spec as object,
        params: year,
        bar: 2000,
    },
    {
        name: 'Balance Sheet',
        spec: balanceSheet.spec as object,
        params: { asOf: TODAY },
        bar: 2000,
    },
]

const partsOf = (value: unknown): number =>
    value !== null && typeof value === 'object'
        ? Object.values(value).reduce<number>((sum, each) => sum + partsOf(each), 1)
        : 1

/** The server and the large book, as `from` says: by its seed, or by a write to the file after its start. */
async function startLarge(from: 'seed' | 'file') {
    const started = performance.now()
    const env = ROWS === 500_000 ? LARGE_ENV : `${LARGE_ENV}-${ROWS}`
    const world = await startWithDatabase(undefined, undefined, from === 'seed' ? env : TEST_ENV)
    say(`start (${from}): ${(performance.now() - started).toFixed(0)} ms`)
    const idOfBook = () =>
        world.open(database =>
            database.prepare("SELECT id FROM books_books WHERE slug = 'main'").get()
        ) as { id: string }
    const { id: book } = idOfBook()
    if (from === 'file') {
        const ids: string[] = []
        for (const account of LARGE_CHART) {
            const row = { id: newId(), book, ...account }
            ids.push((await world.server.records.create('books/accounts', row)).id)
        }
        await world.server.records.create('books/accounts', {
            id: newId(),
            book,
            ...RETAINED_EARNINGS,
        })
        const write = performance.now()
        const database = new DatabaseSync(world.path)
        try {
            database.exec('PRAGMA busy_timeout = 20000')
            const sql = async (strings: TemplateStringsArray, ...values: (string | number)[]) =>
                database.prepare(strings.join('?')).run(...values)
            database.exec('BEGIN IMMEDIATE')
            await writeLargeBook({ sql }, { book, accounts: ids, lines: ROWS })
            database.exec('COMMIT')
        } finally {
            database.close()
        }
        say(`write of ${ROWS} lines: ${(performance.now() - write).toFixed(0)} ms`)
    }
    const [settings] = world.open(database =>
        database.prepare('SELECT id FROM books_settings WHERE book = ?').all(book)
    ) as { id: string }[]
    // The server reads the statistics of the tables before its first write
    await world.server.records.update('books/settings', settings?.id ?? '', {
        business_name: 'Large book',
    })
    return { ...world, book, calls: reportCalls(world) }
}

type Large = Awaited<ReturnType<typeof startLarge>>

async function runOnce({ calls, book }: Large, spec: object, params: object, options: object = {}) {
    const answer = await calls.call('keeper', 'run', {
        spec,
        params,
        query: { book },
        options: { today: TODAY, ...options },
    })
    expect(answer.status, answer.text.slice(0, 1000)).toBe(200)
    return answer
}

async function medianOf(large: Large, spec: object, params: object) {
    const times: number[] = []
    let size = 0
    let rows = 0
    for (let at = 0; at < WARM + RUNS; at++) {
        const started = performance.now()
        const answer = await runOnce(large, spec, params)
        times.push(performance.now() - started)
        size = answer.text.length
        rows = answer.body.rows?.length ?? 0
    }
    const timed = times.slice(WARM).sort((a, b) => a - b)
    const ms = (at: number) => timed.at(at)?.toFixed(0)
    expect(rows).toBeGreaterThan(0)
    return {
        median: timed[Math.floor(RUNS / 2)] ?? Number.NaN,
        text: `${ms(0)} / ${ms(Math.floor(RUNS / 2))} / ${ms(-1)} ms, ${rows} rows, ${size} bytes`,
    }
}

const totalRow = ({ rows }: RunAnswer, label: string) => {
    const found = rows?.find(row => row.label === label)
    expect(found, label).toBeDefined()
    return [found?.cells.current, found?.cells.prior]
}

async function reconcile(large: Large) {
    const { body } = await runOnce(large, balanceSheet.spec as object, { asOf: TODAY })
    expect(totalRow(body, 'Total Assets')).toEqual(totalRow(body, 'Total liabilities and equity'))

    // Each account collapsed: its row has the sides and the ending balance of the year
    const ledger = await runOnce(large, generalLedger.spec as object, year, {
        // No open group: one row for each account
        expand: [],
    })
    const groups = (ledger.body.rows ?? []).filter(row => row.kind === 'group')
    const sum = (id: string) => groups.reduce((total, row) => total + Number(row.cells[id] ?? 0), 0)
    expect(groups.length).toBeGreaterThanOrEqual(LARGE_CHART.length)
    expect(sum('debit')).toBe(sum('credit'))
    expect(sum('debit')).toBeGreaterThan(0)

    // A balance sheet account ends the last year at the total of all its lines
    const totals = large.open(database =>
        database
            .prepare(
                `SELECT a.number || ' ' || a.full_name AS label, a.type,
                     t.debit_total - t.credit_total AS net
                 FROM books_account_totals t JOIN books_accounts a ON a.id = t.account
                 WHERE a.book = ? AND a.type IN ('bank', 'accounts_payable', 'long_term_liability')`
            )
            .all(large.book)
    ) as { label: string; type: string; net: number }[]
    expect(totals.length).toBeGreaterThan(0)
    for (const { label, type, net } of totals) {
        const found = groups.find(row => row.label === label)
        expect(found?.cells.balance, label).toBe(type === 'bank' ? net : -net)
    }
    expect(await checkBook({ database: large.path }, large.book)).toEqual(noDrifts())
}

describe.runIf(ON)('the reports on a large book', { timeout: 3_600_000 }, () => {
    let large: Large | undefined

    beforeAll(async () => {
        for (const { key, spec } of [generalLedger, balanceSheet]) {
            say(`definition ${key}: ${JSON.stringify(spec).length} bytes, ${partsOf(spec)} parts`)
        }
    })
    afterAll(async () => {
        await large?.stop()
    })

    test('with the statistics of a large book, each report is within its bar', async () => {
        large = await startLarge('seed')
        const over: string[] = []
        for (const { name, spec, params, bar } of CASES) {
            const { median, text } = await medianOf(large, spec, params)
            say(`${name}, ${ROWS} lines: ${text}, bar ${bar}`)
            if (median > bar) over.push(`${name}: ${median.toFixed(0)} ms, bar ${bar}`)
        }
        await reconcile(large)
        expect(over).toEqual([])
        await large.stop()
        large = undefined
    })

    test('with the statistics of small tables (G215), the times are printed', async () => {
        large = await startLarge('file')
        for (const { name, spec, params } of CASES) {
            const { text } = await medianOf(large, spec, params)
            say(`${name}, old statistics: ${text}`)
        }
        await reconcile(large)
        await large.stop()
        large = undefined
    })

    // The General Ledger of all accounts, of one year and of all years, as CSV and as Excel file. Each file is read
    // again and compared with runs of the same report. Each export has a new server, for its memory
    test('the export of the General Ledger', async () => {
        const truths = new Map<string, AccountTruth[]>()
        const rowsOfCsv = new Map<string, string>()
        const failed: string[] = []
        for (const period of [year.period, { from: `${FIRST_YEAR}-01-01`, to: TODAY }]) {
            const years = Number(period.to.slice(0, 4)) - Number(period.from.slice(0, 4)) + 1
            for (const format of ['csv', 'xlsx'] as const) {
                const name = `export ${format}, ${years} years`
                large = await startLarge('seed')
                const accounts = accountsWithLines(large)
                const params = { period, accounts }
                const truth = truths.get(period.from) ?? (await truthOf(large, params))
                truths.set(period.from, truth)

                const file = await exportOnce(large, format, params)
                say(`${name}: ${file.text}`)
                await large.stop()
                large = undefined
                if (!file.bytes) {
                    failed.push(`${name}: ${file.text}`)
                    continue
                }

                const rows = format === 'csv' ? csvRows(file.bytes) : xlsxRows(file.bytes)
                const linesOfAccount = (ROWS / LINES_OF_AN_ENTRY / 10) * years
                const wrong = wrongIn(rows, { accounts: truth, linesOfAccount, ...period })
                // The two files have the same rows
                const all = JSON.stringify(rows)
                if (format === 'csv') rowsOfCsv.set(period.from, all)
                else if (all !== rowsOfCsv.get(period.from)) wrong.push('not the rows of the CSV')
                say(
                    `${name}: ${rows.length} rows below the headings, ${truth.length} accounts, ` +
                        `debit ${rows.at(-1)?.debit} = credit ${rows.at(-1)?.credit}, ${wrong.length} wrong`
                )
                failed.push(...wrong.map(text => `${name}: ${text}`))
            }
        }
        expect(failed).toEqual([])
    })
})

const accountsWithLines = ({ open, book }: Large) =>
    (
        open(database =>
            database
                .prepare(
                    `SELECT a.id FROM books_accounts a JOIN books_account_totals t ON t.account = a.id
                     WHERE a.book = ? ORDER BY a.number`
                )
                .all(book)
        ) as { id: string }[]
    ).map(row => row.id)

/** One row of each account closed, and the first balance from the first page of the account alone. */
async function truthOf(large: Large, params: { period: object; accounts: string[] }) {
    const spec = generalLedger.spec as object
    const { body } = await runOnce(large, spec, params, { expand: [] })
    const groups = (body.rows ?? []).filter(row => row.kind === 'group')
    const openings = new Map<string, unknown>()
    for (const account of params.accounts) {
        const one = await runOnce(large, spec, { ...params, accounts: [account] })
        const rows = one.body.rows ?? []
        const label = rows.find(row => row.kind === 'group')?.label ?? ''
        openings.set(label, rows.find(row => row.label === 'Beginning balance')?.cells.balance)
    }
    return groups.map(({ label = '', cells }) => ({
        label,
        opening: openings.get(label),
        debit: cells.debit,
        credit: cells.credit,
        ending: cells.balance,
    }))
}

/** One export as the keeper of the book, with the memory of the server. `bytes` only when the whole file came. */
async function exportOnce({ server, calls, book }: Large, format: string, params: object) {
    const { id: owner, fetch } = await calls.session('keeper')
    const report = await server.records.create('core/reports', {
        owner,
        title: 'General Ledger',
        spec: generalLedger.spec,
    })
    const memory = () =>
        Number(execFileSync('ps', ['-o', 'rss=', '-p', String(server.pid)]).toString()) / 1024
    const before = memory()
    let most = before
    const sampler = setInterval(() => {
        most = Math.max(most, memory())
    }, 100)
    const load = () => execFileSync('uptime').toString().trim()
    const start = load()
    const started = performance.now()
    const since = () => `${(performance.now() - started).toFixed(0)} ms`
    let status = 'no answer'
    let bytes: Uint8Array | undefined
    try {
        // raw write: a server test calls the routes of the reports, and no screen is there
        const answer = await fetch('/api/books/reports/export', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
                reportId: report.id,
                format,
                params,
                query: { book },
                options: { today: TODAY },
                hour12: false,
            }),
        })
        status = `status ${answer.status} after ${since()}`
        if (answer.ok) bytes = new Uint8Array(await answer.arrayBuffer())
        else status += `: ${await answer.text()}`
    } catch (error) {
        status += `, broken after ${since()}: ${String(error)} ${String((error as Error).cause)}`
    } finally {
        clearInterval(sampler)
    }
    const text =
        `${status}, end after ${since()}, ${bytes?.length ?? 0} bytes, memory ${before.toFixed(0)} MB ` +
        `before, ${most.toFixed(0)} MB most. uptime before: ${start}; after: ${load()}`
    return { bytes, text }
}
