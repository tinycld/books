// `books.rebuildBalances`: the job that compares the sums of the accounts with the lines, repairs the sums, and reports
// each entry and line that it cannot repair. A write to the database file passes no rule and no hook, so a test makes a
// fault with it

import { newId, type Row } from '@ferrobase/client'
import { type Client, untilPasses, update } from '@tinycld/core/server-test-helpers'
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'vitest'
import {
    checkBook,
    ENTRIES,
    expectCleanBooks,
    type Ledger,
    type LineOf,
    startLedger,
} from '../tests/ledger-world'

const RUNS = 'books/repair_runs'
const LARGEST = 9_007_199_254_740_991

let ledger: Ledger

beforeAll(async () => {
    // A run time of 0 ms makes each job do one month, so each test goes through the chain of jobs. The hourly check
    // runs only when a test asks for it
    ledger = await startLedger({ 'test.cron': 'held', 'pkg.books.jobRunMs': '0' })
})

afterEach(() => expectCleanBooks(ledger))

afterAll(async () => {
    await ledger?.stop()
})

interface Report {
    counts: Record<'balances' | 'totals' | 'entries' | 'lines', number>
    balances: Row[]
    totals: Row[]
    entries: Row[]
    lines: Row[]
    failures: { period: string; message: string }[]
    failureCount: number
}

const runRow = async (id: string) => (await ledger.server.records.get(RUNS, id)) as Row

const start = async (book = ledger.books.main, by: Client = ledger.owner) => {
    const answer = await by.connection.call('books.rebuildBalances', { book })
    return (answer as { run: string }).run
}

const isInWork = (row: Row) => row.state === 'waiting' || row.state === 'running'

/**
 * The row of a run after it ends. `idle` does not run a job that waits for a retry, and it can answer between two jobs
 * of a chain, so the row says when the run is at its end. The limit of the test stops a run that never ends
 */
async function ended(id: string) {
    let row = await runRow(id)
    while (isInWork(row)) {
        await ledger.server.jobs.drain({ withinMs: 60_000 })
        row = await runRow(id)
    }
    return { ...row, report: row.report as unknown as Report } as Row & { report: Report }
}

const rebuild = async (book = ledger.books.main) => ended(await start(book))

const NOTHING = { balances: 0, totals: 0, entries: 0, lines: 0 }

const plain = (found: Row[]) => found.map(row => ({ ...row }))

const monthsOf = (account: string) =>
    plain(
        ledger.raw(
            `SELECT period, month_start, debit_total, credit_total, currency
             FROM books_account_balances WHERE account = ? ORDER BY period`,
            account
        )
    )

const totalsOf = (account: string) =>
    plain(
        ledger.raw(
            'SELECT debit_total, credit_total FROM books_account_totals WHERE account = ?',
            account
        )
    )

const linesOf = (entry: string) =>
    plain(
        ledger.raw('SELECT * FROM books_journal_lines WHERE entry = ? ORDER BY position, id', entry)
    )

/** A posted entry of 100 from one new account to another. */
async function posted(date: string, book = ledger.books.main) {
    const debit = await ledger.account('bank', {}, book)
    const credit = await ledger.account('bank', {}, book)
    const lines: LineOf[] = [
        [debit, 100, 0],
        [credit, 0, 100],
    ]
    const draft = await ledger.draft(lines, { date }, book)
    const { number } = await ledger.post(draft)
    return { id: draft.id, lines: draft.lines, number, debit, credit }
}

const month = (period: string, debit: number, credit: number) => ({
    period,
    month_start: `${period}-01`,
    debit_total: debit,
    credit_total: credit,
    currency: 'USD',
})

describe('the sums of the accounts', () => {
    test('a wrong month row is corrected', async () => {
        const { debit } = await posted('2030-01-10')
        ledger.raw('UPDATE books_account_balances SET debit_total = 999 WHERE account = ?', debit)
        const run = await rebuild()

        expect(run).toMatchObject({ state: 'done', fixed: 1, started_by: ledger.owner.id })
        expect(run.finished_at).toBeTruthy()
        expect(run.report.counts).toEqual({ ...NOTHING, balances: 1 })
        expect(run.report.balances).toEqual([
            {
                account: debit,
                period: '2030-01',
                storedDebit: '999',
                storedCredit: '0',
                ledgerDebit: '100',
                ledgerCredit: '0',
                storedMonthStart: '2030-01-01',
            },
        ])
        expect(monthsOf(debit)).toEqual([month('2030-01', 100, 0)])
    })

    test('a wrong start day of a month row is corrected', async () => {
        const { debit } = await posted('2030-02-10')
        ledger.raw(
            `UPDATE books_account_balances SET month_start = '2030-02-02' WHERE account = ?`,
            debit
        )

        expect(await rebuild()).toMatchObject({ state: 'done', fixed: 1 })
        expect(monthsOf(debit)).toEqual([month('2030-02', 100, 0)])
    })

    test('a stray month row goes', async () => {
        const account = await ledger.account('bank')
        ledger.raw(
            `INSERT INTO books_account_balances
                 (id, book, account, period, month_start, debit_total, credit_total, currency)
             VALUES (?, ?, ?, '2041-07', '2041-07-01', 5, 0, 'USD')`,
            newId(),
            ledger.books.main,
            account
        )
        const run = await rebuild()

        expect(run).toMatchObject({ state: 'done', fixed: 1 })
        expect(run.report.balances).toMatchObject([
            { account, period: '2041-07', storedDebit: '5', ledgerDebit: '0' },
        ])
        expect(monthsOf(account)).toEqual([])
    })

    test('a month row that is missing comes back', async () => {
        const { credit } = await posted('2030-03-31')
        ledger.raw('DELETE FROM books_account_balances WHERE account = ?', credit)
        const run = await rebuild()

        expect(run).toMatchObject({ state: 'done', fixed: 1 })
        expect(run.report.balances).toMatchObject([
            { account: credit, storedDebit: '0', storedMonthStart: '', ledgerCredit: '100' },
        ])
        expect(monthsOf(credit)).toEqual([month('2030-03', 0, 100)])
    })

    test('a wrong, a missing and a stray total of an account are corrected', async () => {
        const first = await posted('2030-04-10')
        const stray = await ledger.account('bank')
        ledger.raw(
            'UPDATE books_account_totals SET credit_total = 7 WHERE account = ?',
            first.debit
        )
        ledger.raw('DELETE FROM books_account_totals WHERE account = ?', first.credit)
        ledger.raw(
            `INSERT INTO books_account_totals (id, book, account, debit_total, credit_total, currency)
             VALUES (?, ?, ?, 3, 0, 'USD')`,
            newId(),
            ledger.books.main,
            stray
        )
        const run = await rebuild()

        expect(run).toMatchObject({ state: 'done', fixed: 3 })
        expect(run.report.counts).toEqual({ ...NOTHING, totals: 3 })
        expect(run.report.totals).toHaveLength(3)
        expect(totalsOf(first.debit)).toEqual([{ debit_total: 100, credit_total: 0 }])
        expect(totalsOf(first.credit)).toEqual([{ debit_total: 0, credit_total: 100 }])
        expect(totalsOf(stray)).toEqual([])
    })

    test('a second run finds nothing', async () => {
        const run = await rebuild()

        expect(run).toMatchObject({ state: 'done', fixed: 0 })
        expect(run.report).toMatchObject({
            counts: NOTHING,
            balances: [],
            totals: [],
            entries: [],
            lines: [],
            failures: [],
            failureCount: 0,
        })
    })

    test('a book with no entry ends done', async () => {
        expect(await rebuild(ledger.books.third)).toMatchObject({ state: 'done', fixed: 0 })
    })
})

describe('what it reports and does not change', () => {
    // No month row and no entry has the month of the wrong date: only the line does
    test('a line with a wrong date is reported and not changed', async () => {
        const entry = await posted('2030-05-10')
        const line = entry.lines[0] as string
        ledger.raw(`UPDATE books_journal_lines SET date = '2042-01-15' WHERE id = ?`, line)
        const before = linesOf(entry.id)
        const run = await rebuild()

        expect(run.state).toBe('done')
        expect(run.report.lines).toEqual([
            {
                line,
                entry: entry.id,
                entryStatus: 'posted',
                posted: true,
                date: '2042-01-15',
                entryDate: '2030-05-10',
            },
        ])
        expect(linesOf(entry.id)).toEqual(before)
        // The sums follow the lines, as the register and the reports read them
        expect(monthsOf(entry.debit)).toEqual([month('2042-01', 100, 0)])

        ledger.raw(`UPDATE books_journal_lines SET date = '2030-05-10' WHERE id = ?`, line)
        expect(await rebuild()).toMatchObject({ state: 'done', fixed: 2 })
    })

    test('a line with no stamp and a draft line with a stamp are reported', async () => {
        const entry = await posted('2030-06-10')
        const unstamped = entry.lines[1] as string
        const draft = await ledger.draft(
            [
                [entry.debit, 5, 0],
                [entry.credit, 0, 5],
            ],
            { date: '2030-06-20' }
        )
        const stamped = draft.lines[0] as string
        ledger.raw('UPDATE books_journal_lines SET posted = 0 WHERE id = ?', unstamped)
        ledger.raw(`UPDATE books_journal_lines SET date = '2030-06-20' WHERE id = ?`, stamped)
        const run = await rebuild()

        expect(run.report.lines).toEqual(
            expect.arrayContaining([
                expect.objectContaining({ line: unstamped, posted: false }),
                expect.objectContaining({ line: stamped, entryStatus: 'draft' }),
            ])
        )
        expect(run.report.counts.lines).toBe(2)

        ledger.raw('UPDATE books_journal_lines SET posted = 1 WHERE id = ?', unstamped)
        ledger.raw('UPDATE books_journal_lines SET date = NULL WHERE id = ?', stamped)
        await rebuild()
    })

    test('an entry that does not balance is reported and its lines stay', async () => {
        const entry = await posted('2030-07-10')
        const line = entry.lines[0] as string
        ledger.raw('UPDATE books_journal_lines SET debit = 150 WHERE id = ?', line)
        const before = linesOf(entry.id)
        const run = await rebuild()

        expect(run).toMatchObject({ state: 'done', fixed: 2 })
        expect(run.report.entries).toEqual([
            {
                entry: entry.id,
                number: entry.number,
                status: 'posted',
                total: '100',
                debits: '150',
                credits: '100',
            },
        ])
        expect(linesOf(entry.id)).toEqual(before)
        expect(await ledger.server.records.get(ENTRIES, entry.id)).toMatchObject({ total: 100 })
        // It stays until a person corrects the source
        expect((await rebuild()).report.counts).toEqual({ ...NOTHING, entries: 1 })

        ledger.raw('UPDATE books_journal_lines SET debit = 100 WHERE id = ?', line)
        await rebuild()
    })

    test('lists 100 entries of a larger fault and counts all', async () => {
        const ids = Array.from({ length: 101 }, () => newId())
        for (const id of ids) {
            ledger.raw(
                `INSERT INTO books_journal_entries
                     (id, book, date, status, doc_type, origin, number, total, currency)
                 VALUES (?, ?, '2030-08-10', 'posted', 'journal', 'manual', ?, ?, 'USD')`,
                id,
                ledger.books.main,
                'N'.repeat(5000),
                LARGEST
            )
        }
        const run = await rebuild()

        expect(run.state).toBe('done')
        expect(run.report.counts.entries).toBe(101)
        expect(run.report.entries).toHaveLength(100)
        expect(String(run.report.entries[0]?.number)).toHaveLength(32)

        ledger.raw(
            `DELETE FROM books_journal_entries WHERE date = '2030-08-10' AND total = ?`,
            LARGEST
        )
    })
})

describe('a month that cannot be rebuilt', () => {
    test('does not stop the other months, and the run says why', async () => {
        const first = await posted('2033-01-10')
        const second = await posted('2033-02-10')
        const third = await posted('2033-03-10')
        // Two lines of one account, whose sum is above what a month row holds
        ledger.raw(
            'UPDATE books_journal_lines SET debit = ?, account = ? WHERE entry = ?',
            LARGEST,
            second.debit,
            second.id
        )
        for (const { debit } of [first, third]) {
            ledger.raw('UPDATE books_account_balances SET debit_total = 1 WHERE account = ?', debit)
        }
        // A right total of the account whose month fails: its month row is gone
        ledger.raw('DELETE FROM books_account_balances WHERE account = ?', second.credit)
        const run = await rebuild()

        expect(run).toMatchObject({ state: 'failed', fixed: 2 })
        expect(run.report.failureCount).toBe(2)
        expect(run.report.failures).toEqual([
            {
                period: '2033-02',
                message:
                    '2033-02 could not be rebuilt. A sum is above the largest amount Books can store.',
            },
            {
                period: '',
                message:
                    'The totals of the accounts were not rebuilt, because a month could not be rebuilt.',
            },
        ])
        expect(run.finished_at).toBeTruthy()
        expect(monthsOf(first.debit)).toEqual([month('2033-01', 100, 0)])
        expect(monthsOf(third.debit)).toEqual([month('2033-03', 100, 0)])
        // The totals step reads the month rows, so it would make this right total wrong
        expect(totalsOf(second.credit)).toEqual([{ debit_total: 0, credit_total: 100 }])
        expect(run.report.totals.map(row => row.account)).toContain(second.credit)

        ledger.raw(
            'UPDATE books_journal_lines SET debit = 100, credit = 0, account = ? WHERE id = ?',
            second.debit,
            second.lines[0] as string
        )
        ledger.raw(
            'UPDATE books_journal_lines SET debit = 0, credit = 100, account = ? WHERE id = ?',
            second.credit,
            second.lines[1] as string
        )
        expect(await rebuild()).toMatchObject({ state: 'done' })
    })
})

describe('a row of another book', () => {
    test('a rebuild changes no row of an account of another book and names none', async () => {
        const first = await posted('2034-01-10')
        await ledger.post(
            await ledger.draft(
                [
                    [first.debit, 100, 0],
                    [first.credit, 0, 100],
                ],
                { date: '2034-02-10' }
            )
        )
        ledger.raw(
            `UPDATE books_account_balances SET book = ? WHERE account = ? AND period = '2034-01'`,
            ledger.books.second,
            first.debit
        )
        const rowsOf = () => [
            plain(
                ledger.raw(
                    'SELECT book, debit_total FROM books_account_totals WHERE account = ?',
                    first.debit
                )
            ),
            plain(
                ledger.raw(
                    'SELECT book, period FROM books_account_balances WHERE account = ? ORDER BY period',
                    first.debit
                )
            ),
        ]
        const before = rowsOf()

        const other = await start(ledger.books.second)
        const run = await ended(other)
        expect(rowsOf()).toEqual(before)
        expect(JSON.stringify(run.report)).not.toContain(first.debit)

        // The rebuild of the book of the account corrects the row
        expect(await rebuild()).toMatchObject({ state: 'done', fixed: 1 })
        expect(rowsOf()).toEqual([
            [{ book: ledger.books.main, debit_total: 200 }],
            [
                { book: ledger.books.main, period: '2034-01' },
                { book: ledger.books.main, period: '2034-02' },
            ],
        ])
    })
})

describe('a date that is no date', () => {
    // Only a write to the file makes it: the month after it is the same month again
    test('ends the run, and the check of the book fails', { timeout: 20_000 }, async () => {
        const entry = await posted('2036-03-10')
        const set = (date: string) => {
            ledger.raw('UPDATE books_journal_entries SET date = ? WHERE id = ?', date, entry.id)
            ledger.raw('UPDATE books_journal_lines SET date = ? WHERE entry = ?', date, entry.id)
        }
        set('2036-03-31x')
        try {
            const run = await rebuild()
            expect(run.state).toBe('failed')
            expect(run.report.failures).toEqual([
                {
                    period: '',
                    message:
                        'The rebuild could not go past 2036-03, because a date in it is not valid.',
                },
            ])
            await expect(checkBook(ledger, ledger.books.main)).rejects.toThrow('2036-03')
        } finally {
            set('2036-03-10')
        }
        expect(await rebuild()).toMatchObject({ state: 'done' })
    })
})

describe('the jobs of a run', () => {
    const INDEX = 'ix_books_journal_entries:book,date'

    const jobs = () => ledger.server.jobs.list()

    test('a job that fails after a commit is tried again, and the run ends done', async () => {
        const entries = [await posted('2037-01-10'), await posted('2037-02-10')]
        for (const { debit } of entries) {
            ledger.raw('UPDATE books_account_balances SET debit_total = 1 WHERE account = ?', debit)
        }
        // The job that follows a month is refused, after the month is stored
        ledger.raw(
            `CREATE TRIGGER a17_no_next BEFORE INSERT ON _jobs
             WHEN NEW.name = 'books.repair'
                 AND EXISTS (SELECT 1 FROM books_repair_runs WHERE state = 'running')
             BEGIN SELECT RAISE(ABORT, 'no next job'); END`
        )
        let run = ''
        try {
            run = await start()
            await ledger.server.jobs.idle()
            expect(await runRow(run)).toMatchObject({ state: 'running' })
            expect((await jobs()).jobs).toMatchObject([{ name: 'books.repair', attempt: 2 }])
        } finally {
            ledger.raw('DROP TRIGGER a17_no_next')
        }

        const row = await ended(run)
        expect(row).toMatchObject({ state: 'done', fixed: 2 })
        expect(row.report.failureCount).toBe(0)
    })

    test('two jobs of one run do each month one time', async () => {
        const entries = [
            await posted('2038-01-10'),
            await posted('2038-02-10'),
            await posted('2038-03-10'),
        ]
        for (const { debit } of entries) {
            ledger.raw('UPDATE books_account_balances SET debit_total = 1 WHERE account = ?', debit)
        }
        const [index] = ledger.raw('SELECT sql FROM sqlite_master WHERE name = ?', INDEX)
        // The first job fails before its first step and waits, so that a second job can be put beside it
        ledger.raw(`DROP INDEX "${INDEX}"`)
        let run = ''
        try {
            run = await start()
            await ledger.server.jobs.idle()
        } finally {
            ledger.raw(String(index?.sql))
        }
        ledger.raw(
            `INSERT INTO _jobs (id, kind, package, name, payload, key, state, attempts, run_at, created_at, updated_at)
             SELECT ?, kind, package, name, payload, NULL, 'waiting', 0, run_at, created_at, updated_at
             FROM _jobs WHERE name = 'books.repair'`,
            newId()
        )
        expect((await jobs()).jobs).toHaveLength(2)

        const row = await ended(run)
        await ledger.server.jobs.drain({ withinMs: 60_000 })
        expect(row).toMatchObject({ state: 'done', fixed: 3 })
        expect(row.report.counts).toEqual({ ...NOTHING, balances: 3 })
        expect((await jobs()).jobs).toEqual([])
    })

    test('a job that fails at each of its attempts ends the run at once', async () => {
        await posted('2039-01-10')
        const [index] = ledger.raw('SELECT sql FROM sqlite_master WHERE name = ?', INDEX)
        ledger.raw(`DROP INDEX "${INDEX}"`)
        let run = ''
        try {
            run = await start()
            // The delays of the retries are 10, 20, 40 and 80 s
            await ledger.server.jobs.drain({ withinMs: 300_000 })
        } finally {
            ledger.raw(String(index?.sql))
        }

        const row = await runRow(run)
        expect(row.state).toBe('failed')
        expect((row.report as unknown as Report).failures).toEqual([
            { period: '', message: STOPPED },
        ])
    })

    test('a book keeps its last 20 runs', async () => {
        ledger.raw('DELETE FROM books_repair_runs WHERE book = ?', ledger.books.third)
        const old: string[] = []
        for (let at = 1; at <= 25; at++) {
            old.push(await waiting({ book: ledger.books.third, state: 'done' }, at))
        }
        const run = await rebuild(ledger.books.third)

        const kept = ledger.raw(
            'SELECT id FROM books_repair_runs WHERE book = ? ORDER BY started_at',
            ledger.books.third
        )
        expect(kept).toHaveLength(20)
        expect(kept.at(-1)?.id).toBe(run.id)
        expect(kept[0]?.id).toBe(old[6])
    })
})

const waiting = async (set: Row, beatAt: number) =>
    (
        await ledger.server.records.create(RUNS, {
            id: newId(),
            book: ledger.books.main,
            state: 'waiting',
            started_at: beatAt,
            beat_at: beatAt,
            ...set,
        })
    ).id

const drop = (id: string) => ledger.raw('DELETE FROM books_repair_runs WHERE id = ?', id)

const HOUR = 3_600_000
const STOPPED = 'The rebuild stopped before its end. Start it again.'

describe('the start of a run', () => {
    test('a second start while one waits gives the same run', async () => {
        const run = await waiting({}, Date.now())
        expect(await start()).toBe(run)
        drop(run)
    })

    test('a run with no progress is failed, and a new run starts', async () => {
        // The book keeps its last runs by their start, and this one started an hour ago
        ledger.raw('DELETE FROM books_repair_runs WHERE book = ?', ledger.books.main)
        const old = await waiting({ state: 'running' }, Date.now() - HOUR)
        const run = await rebuild()

        expect(run.id).not.toBe(old)
        expect(run.state).toBe('done')
        const stopped = await runRow(old)
        expect(stopped.state).toBe('failed')
        expect((stopped.report as unknown as Report).failures).toEqual([
            { period: '', message: STOPPED },
        ])
    })

    test('the regular check ends a run with no progress and no other', async () => {
        const old = await waiting({ state: 'running' }, Date.now() - HOUR)
        const fresh = await waiting({ book: ledger.books.second }, Date.now())
        await ledger.server.cron.run('books', 'books.repair-stale')
        await ledger.server.jobs.idle()

        expect((await runRow(old)).state).toBe('failed')
        expect((await runRow(fresh)).state).toBe('waiting')
        drop(old)
        drop(fresh)
    })

    const refusals = {
        admin: {
            reason: 'rebuild_admin',
            message: 'Only a Books admin can rebuild balances.',
        },
        access: { reason: 'book_no_access', message: 'You do not have access to this book.' },
        readOnly: { reason: 'book_read_only', message: 'Your access to this book is read-only.' },
    }

    test('only an admin of the book starts it', async () => {
        const { main } = ledger.books
        for (const name of ['reader', 'keeper'] as const) {
            await expect(start(main, await ledger.person(name))).rejects.toMatchObject(
                refusals.admin
            )
        }
        await expect(start(main, await ledger.person('other'))).rejects.toMatchObject(
            refusals.admin
        )
        for (const name of ['manager', 'books'] as const) {
            await start(main, await ledger.person(name))
            await ledger.server.jobs.drain({ withinMs: 60_000 })
        }
    })

    test('a person with read-only package access does not start it', async () => {
        const limited = await ledger.person('limited')
        const { id } = await ledger.server.records.create('core/org_pkg_access', {
            user: limited.id,
            pkg: 'books',
            access: 'readonly',
        })
        await expect(start(ledger.books.main, limited)).rejects.toMatchObject(refusals.admin)
        ledger.raw('DELETE FROM core_org_pkg_access WHERE id = ?', id)
    })

    test('a person who sees no book is told no more', async () => {
        const guest = await ledger.person('guest')
        await expect(start(ledger.books.second, guest)).rejects.toMatchObject(refusals.access)
    })

    test('an archived book is not repaired', async () => {
        const archive = (archived: boolean) =>
            update(ledger.owner, 'books/books', ledger.books.main, { archived })
        await archive(true)
        try {
            await expect(start()).rejects.toMatchObject(refusals.readOnly)
        } finally {
            await archive(false)
        }
        await ledger.server.jobs.drain({ withinMs: 60_000 })
    })
})

// With the run time of the app one job does all the months of a small book, in one turn after another
describe('a run with the run time of the app', () => {
    let real: Ledger

    beforeAll(async () => {
        real = await startLedger({ 'test.cron': 'held' })
    })

    afterAll(async () => {
        await real?.stop()
    })

    test('does each month in one job', async () => {
        const till = await real.account('bank')
        const sales = await real.account('bank')
        for (const date of ['2030-01-10', '2030-02-10', '2030-03-10']) {
            await real.post(
                await real.draft(
                    [
                        [till, 100, 0],
                        [sales, 0, 100],
                    ],
                    { date }
                )
            )
        }
        real.raw('DELETE FROM books_account_balances')
        const { run } = (await real.owner.connection.call('books.rebuildBalances', {
            book: real.books.main,
        })) as { run: string }
        await real.server.jobs.drain({ withinMs: 60_000 })

        const row = await real.server.records.get(RUNS, run)
        expect(row).toMatchObject({ state: 'done', fixed: 6 })
        // The row is made, then each of the three months and the totals write it one time
        expect(row?._version).toBe(5)
        await expectCleanBooks(real)
    })
})

// Each job does one month, so 600 months keep a run in work while the test writes
describe('a run of many months', () => {
    const MONTHS = 600
    const periodOf = (at: number) =>
        `${1970 + Math.floor(at / 12)}-${String(1 + (at % 12)).padStart(2, '0')}`
    let till = ''
    let sales = ''
    const ids: string[] = []

    beforeAll(async () => {
        till = await ledger.account('bank', {}, ledger.books.second)
        sales = await ledger.account('bank', {}, ledger.books.second)
        ledger.open(database => {
            const entry = database.prepare(
                `INSERT INTO books_journal_entries
                     (id, book, date, status, doc_type, origin, number, sequence, number_key, total, currency,
                      card_payment)
                 VALUES (?, ?, ?, 'posted', 'journal', 'manual', ?, ?, ?, 100, 'USD', 0)`
            )
            const line = database.prepare(
                `INSERT INTO books_journal_lines
                     (id, book, entry, account, debit, credit, position, posted, date, currency, card_payment,
                      doc_type)
                 VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, 'USD', 0, 'journal')`
            )
            database.exec('BEGIN IMMEDIATE')
            for (let at = 0; at < MONTHS; at++) {
                const id = newId()
                const date = `${periodOf(at)}-15`
                const number = 10_000 + at
                ids.push(id)
                entry.run(id, ledger.books.second, date, String(number), number, number)
                line.run(newId(), ledger.books.second, id, till, 100, 0, 1, date)
                line.run(newId(), ledger.books.second, id, sales, 0, 100, 2, date)
            }
            database.exec('COMMIT')
        })
        // No month row and no total: the run makes them
    })

    const inWork = async (run: string) => {
        const row = await runRow(run)
        expect(row.state).toBe('running')
        return String(row.next_period)
    }

    test('a post, a void, a correction and an opening entry between two months are kept, and a reader of the row sees each state', async () => {
        const states: string[] = []
        const errors: unknown[] = []
        const manager = await ledger.person('other')
        const see = (row: Row) => {
            if (row.book !== ledger.books.second) return
            if (states.at(-1) !== row.state) states.push(String(row.state))
        }
        let isReady = false
        const end = manager.connection.subscribe(
            RUNS,
            { where: null },
            {
                onSnapshot: () => {
                    isReady = true
                },
                onInsert: row => see(row as Row),
                onUpdate: row => see(row as Row),
                onDelete: () => {},
                onDelta: () => {},
                onError: error => errors.push(error),
            }
        )
        await untilPasses(() => expect(isReady).toBe(true))

        const run = await start(ledger.books.second, manager)
        await untilPasses(async () => {
            expect((await runRow(run)).next_period).toBeTruthy()
        })
        const first = periodOf(0)
        const last = periodOf(MONTHS - 1)
        const made = async (date: string, set: Row = {}) => {
            const draft = await ledger.draft(
                [
                    [till, 7, 0],
                    [sales, 0, 7],
                ],
                { date, ...set },
                ledger.books.second
            )
            await ledger.post(draft)
        }
        // A month that the run did and a month that it did not do
        await made(`${first}-20`)
        await made(`${last}-20`)
        await ledger.owner.connection.call('books.voidEntry', { id: ids[1] as string })
        await made(`${periodOf(MONTHS - 2)}-15`, { replaces: ids[MONTHS - 2] as string })
        await made(`${periodOf(2)}-01`, { origin: 'opening_balance' })
        // The proof that the writes came between two months of the run
        const reached = await inWork(run)
        expect(reached > first && reached < last).toBe(true)

        expect(await ended(run)).toMatchObject({ state: 'done' })
        await untilPasses(() => expect(states.at(-1)).toBe('done'))
        // The first state can be gone before the server sends it
        expect(states.slice(-2)).toEqual(['running', 'done'])
        expect(errors).toEqual([])
        end()
        const [total] = totalsOf(till)
        // 600 entries of 100, four posts of 7, and the mirror of 100 of the void and of the corrected entry
        expect(total?.debit_total).toBe(MONTHS * 100 + 4 * 7)
        expect(total?.credit_total).toBe(2 * 100)
    }, 120_000)

    test('a book that is archived during a run ends it with that reason', async () => {
        ledger.raw('DELETE FROM books_account_balances WHERE book = ?', ledger.books.second)
        ledger.raw('DELETE FROM books_account_totals WHERE book = ?', ledger.books.second)
        const run = await start(ledger.books.second)
        const archive = (archived: boolean) =>
            update(ledger.owner, 'books/books', ledger.books.second, { archived })
        await archive(true)
        const row = await ended(run)
        await archive(false)

        expect(row.state).toBe('failed')
        expect(row.report.failures).toEqual([
            {
                period: '',
                message:
                    'The book was archived during the rebuild. Take it out of the archive and start again.',
            },
        ])
        expect(await rebuild(ledger.books.second)).toMatchObject({ state: 'done' })
    }, 120_000)
})
