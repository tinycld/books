// The time of the first page of a register and of `books.registerStart`, for an account with 100,000 lines in a book of
// 500,000. The results are in docs/v1-measurements.md. It runs only with BOOKS_MEASURE=1. The rows are written to the
// database file of a new server, so its statistics are those of the empty tables, as right after a seed (G215).
// The frames are those that the page of the register sends

import { loadavg } from 'node:os'
import { expect, test } from 'vitest'
import { SOCKET_PROTOCOL } from '../../tests/helpers/protocol'
import { type Ledger, startLedger } from '../../tests/ledger-world'

const LINES = 500_000
const OF_ACCOUNT = 100_000
const RUNS = 20
const PAGE = 200
const ANSWER_MS = 60_000

const say = (text: string) => process.stdout.write(`${text}, load ${loadavg()[0]?.toFixed(1)}\n`)

const spread = (times: number[]) => {
    const sorted = [...times].sort((a, b) => a - b)
    return [sorted[0], sorted[sorted.length >> 1], sorted.at(-1)]
        .map(ms => ms?.toFixed(0))
        .join(' / ')
}

/** Two lines for each entry, over ten years. The first line of each of the first entries is on the measured account. */
function write(ledger: Ledger, accounts: string[]) {
    const book = ledger.books.main
    const [measured, ...others] = accounts
    ledger.open(database => {
        database.exec('BEGIN IMMEDIATE')
        const day = (entry: string) =>
            `printf('%d-%02d-%02d', 2018 + ${entry} % 10, 1 + (${entry} / 10) % 12, 1 + (${entry} / 120) % 28)`
        database
            .prepare(
                `WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i + 1 FROM n WHERE i < ${LINES / 2 - 1})
                 INSERT INTO books_journal_entries (id, book, date, status, doc_type, origin, total, currency, number)
                 SELECT '01J' || printf('%023d', i), ?, ${day('i')}, 'posted', 'journal', 'manual', 100, 'USD',
                     'JE-' || i FROM n`
            )
            .run(book)
        database
            .prepare(
                `WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i + 1 FROM n WHERE i < ${LINES - 1})
                 INSERT INTO books_journal_lines
                     (id, book, entry, account, debit, credit, position, posted, date, currency, doc_type)
                 SELECT '01K' || printf('%023d', i), ?, '01J' || printf('%023d', i / 2),
                     CASE WHEN i % 2 = 0 AND i / 2 < ${OF_ACCOUNT} THEN ?
                         ELSE json_extract(?, '$[' || ((i + i / 2) % ${others.length}) || ']') END,
                     CASE WHEN i % 2 = 0 THEN 100 ELSE 0 END, CASE WHEN i % 2 = 1 THEN 100 ELSE 0 END,
                     i % 2 + 1, 1, ${day('(i / 2)')}, 'USD', 'journal' FROM n`
            )
            .run(book, measured ?? '', JSON.stringify(others))
        database
            .prepare(
                `INSERT INTO books_account_balances
                     (id, book, account, period, month_start, debit_total, credit_total, currency)
                 SELECT '01M' || printf('%023d', row_number() OVER ()), book, account, substr(date, 1, 7),
                     substr(date, 1, 7) || '-01', sum(debit), sum(credit), 'USD'
                 FROM books_journal_lines WHERE book = ? AND posted = 1 GROUP BY account, substr(date, 1, 7)`
            )
            .run(book)
        database.exec('COMMIT')
    })
}

interface Frame {
    t: string
    sub?: string
    ok?: boolean
    rows?: { id: string; entry?: string }[]
}

/** A socket of the owner, which answers one frame by one promise. */
async function socketOf(ledger: Ledger) {
    const { token } = await ledger.server.signInAs('user@tinycld.org')
    const socket = new WebSocket(`${ledger.server.url.replace(/^http/, 'ws')}/ws`)
    const waiting = new Map<string, (frame: Frame) => void>()
    const ready = new Promise<void>((resolve, reject) => {
        socket.addEventListener('open', () =>
            socket.send(JSON.stringify({ t: 'hello', protocol: SOCKET_PROTOCOL, token }))
        )
        socket.addEventListener('message', event => {
            const frame = JSON.parse(String(event.data)) as Frame & { id?: string }
            if (frame.t === 'ready') resolve()
            else if (frame.t === 'error') {
                say(`refused: ${String(event.data)}`)
                reject(new Error(String(event.data)))
                waiting.get(frame.id ?? '')?.(frame)
            } else waiting.get(frame.sub ?? frame.id ?? '')?.(frame)
        })
    })
    await ready
    const ask = (id: string, message: object) =>
        new Promise<Frame>((resolve, reject) => {
            const late = setTimeout(() => reject(new Error(`no answer for ${id}`)), ANSWER_MS)
            waiting.set(id, frame => {
                clearTimeout(late)
                resolve(frame)
            })
            socket.send(JSON.stringify(message))
        })
    return { ask, send: (message: object) => socket.send(JSON.stringify(message)), socket }
}

type Socket = Awaited<ReturnType<typeof socketOf>>

/** The first page as the app loads it: the lines and the sums at one time, then the entries and their lines. */
async function firstPage(
    { ask, send }: Socket,
    account: string,
    range: { from: string; to: string },
    direction: 'asc' | 'desc',
    at: number
) {
    const where = {
        _and: [
            { account: { _eq: account } },
            { posted: { _eq: true } },
            { date: { _gte: range.from } },
            { date: { _lte: range.to } },
        ],
    }
    const orderBy = [
        { field: 'date', direction, nulls: 'last' },
        { field: 'id', direction, nulls: 'first' },
    ]
    const names = { lines: `l${at}`, entries: `e${at}`, siblings: `s${at}`, sums: `c${at}` }
    const started = performance.now()
    let sumsTime = 0
    const sums = ask(names.sums, {
        t: 'call',
        id: names.sums,
        name: 'books.registerStart',
        args: { account, ...range },
    }).then(frame => {
        sumsTime = performance.now() - started
        return frame
    })
    const lines = await ask(names.lines, {
        t: 'sub',
        id: names.lines,
        collection: 'books/journal_lines',
        where,
        orderBy,
        limit: PAGE + 1,
    })
    // A page ends at the end of a day, so it holds more rows than its size
    const values = (lines.rows ?? []).map(row => row.entry)
    const byKeys = (id: string, collection: string, field: string) =>
        ask(id, { t: 'sub', id, collection, keys: { field, values } })
    const [entries, siblings] = await Promise.all([
        byKeys(names.entries, 'books/journal_entries', 'id'),
        byKeys(names.siblings, 'books/journal_lines', 'entry'),
    ])
    const answer = await sums
    const time = performance.now() - started
    for (const id of [names.lines, names.entries, names.siblings]) send({ t: 'unsub', id })
    expect(answer.ok).toBe(true)
    expect(lines.rows?.length).toBeGreaterThan(PAGE)
    expect(entries.rows?.length).toBe(values.length)
    // Two lines for each entry
    expect(siblings.rows?.length).toBe(2 * values.length)
    return { time, sumsTime, rows: values.length }
}

test.runIf(process.env.BOOKS_MEASURE === '1')(
    'the first page of a register with 100,000 lines in 500,000',
    { timeout: 3_600_000 },
    async () => {
        const ledger = await startLedger()
        try {
            const accounts: string[] = []
            for (let at = 0; at < 100; at++) accounts.push(await ledger.account('bank'))
            write(ledger, accounts)
            const account = accounts[0] ?? ''
            const cases = [
                ['one month, newest', { from: '2027-03-01', to: '2027-03-28' }, 'desc'],
                ['one year, newest', { from: '2027-01-01', to: '2027-12-31' }, 'desc'],
                ['one year, oldest', { from: '2027-01-01', to: '2027-12-31' }, 'asc'],
                ['all ten years, newest', { from: '2018-01-01', to: '2027-12-31' }, 'desc'],
            ] as const
            let at = 0
            for (const [name, range, direction] of cases) {
                const pages: number[] = []
                const sums: number[] = []
                let count = 0
                // A connection has a limit of its messages in a time
                const socket = await socketOf(ledger)
                for (let run = 0; run < RUNS; run++) {
                    const times = await firstPage(socket, account, range, direction, at++)
                    count = times.rows
                    pages.push(times.time)
                    sums.push(times.sumsTime)
                }
                say(
                    `${name} (${count} rows): first page ms ${spread(pages)}, registerStart ms ${spread(sums)}, first run ${pages[0]?.toFixed(0)}`
                )
                socket.socket.close()
            }
        } finally {
            await ledger.stop()
        }
    }
)
