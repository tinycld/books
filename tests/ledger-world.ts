// A server with the books of the test of the ledger, and the writes and reads that its tests share. Each draft is
// written as a client writes it. Only server test files import this file. It is not in `server/`: it takes the helpers
// of core, which have the types of Node

import { globSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { connect, newId, type Row } from '@ferrobase/client'
import { type Client, rows, startCoreServer } from '@tinycld/core/server-test-helpers'
import { expect, vi } from 'vitest'
import { verifyBook } from '../server/ledger/verify'
import { emailOf, OWNER, type PersonName, TEST_ENV } from '../server/test-books'
import { accountRow, lineRow } from '../server/test-ledger'
import { noDrifts } from '../shared/repair-report'

export const ENTRIES = 'books/journal_entries'
export const LINES = 'books/journal_lines'
export const ACCOUNTS = 'books/accounts'
export const DAY = '2030-05-10'

/** One line: the account, the debit and the credit. */
export type LineOf = [account: string, debit: number, credit: number]

export interface Draft {
    id: string
    revision: number
    lines: string[]
}

export interface Posted {
    sequence: number
    number: string
    total: number
    revision: number
}

const DETAIL_TYPES = {
    bank: 'checking',
    expense: 'rent_lease',
    income: 'service_income',
    equity: 'owners_equity',
    other_asset: 'security_deposits',
} as const

/** Another start than that of a server test, such as a server of an older build for a measurement. */
export type StartServer = typeof startCoreServer

/**
 * A server whose directory is in one of our own, so that a test can open its database file. `settings` are settings of
 * the server.
 */
export async function startWithDatabase(
    settings?: Record<string, string>,
    start: StartServer = startCoreServer,
    env = TEST_ENV
) {
    const directory = mkdtempSync(join(tmpdir(), 'books-ledger-'))
    const clean = () => rmSync(directory, { recursive: true, force: true })
    const before = process.env.TMPDIR
    process.env.TMPDIR = directory
    try {
        const server = await start(env, settings)
        const [path] = globSync(join(directory, '*/db/data.sqlite'))
        if (path === undefined) throw new Error('the server has no database file')
        const file = path

        /** The database file of the server. A write there passes no rule, no hook and no limit of the server. */
        function open<T>(run: (database: DatabaseSync) => T): T {
            const database = new DatabaseSync(file)
            try {
                // A job of the server can hold the writer, and with no wait SQLite fails at once
                database.exec('PRAGMA busy_timeout = 20000')
                return run(database)
            } finally {
                database.close()
            }
        }

        const stop = () => server.stop().finally(clean)
        return { server, path, open, stop }
    } catch (error) {
        clean()
        throw error
    } finally {
        if (before === undefined) delete process.env.TMPDIR
        else process.env.TMPDIR = before
    }
}

/** `settings` are settings of the server, such as a limit of a measurement. */
export async function startLedger(settings?: Record<string, string>, start?: StartServer) {
    const { server, path, open, stop: stopServer } = await startWithDatabase(settings, start)
    const clients = new Map<string, Client>()
    const books = { main: '', second: '', third: '' }

    const person = async (name: PersonName | 'owner'): Promise<Client> => {
        const known = clients.get(name)
        if (known !== undefined) return known
        const email = name === 'owner' ? OWNER : emailOf(name)
        const { id, token } = await server.signInAs(email)
        const url = `${server.url.replace(/^http/, 'ws')}/ws`
        const connection = connect({ url, auth: () => token })
        const client = { id, connection }
        clients.set(name, client)
        await vi.waitFor(() => expect(connection.status()).toBe('open'), { timeout: 5_000 })
        return client
    }

    const owner = await person('owner')
    const found = await rows(owner, 'books/books')
    for (const slug of ['main', 'second', 'third'] as const) {
        books[slug] = String(found.find(row => row.slug === slug)?.id)
    }

    /** An account with a name of its own. */
    async function account(type: keyof typeof DETAIL_TYPES, set: Row = {}, book = books.main) {
        const name = `Account ${newId()}`
        const row = accountRow(book, { name, type, detail_type: DETAIL_TYPES[type], ...set })
        return (await server.records.create(ACCOUNTS, row)).id
    }

    /** A draft as the owner's client saves it: the entry and its lines in one write. */
    async function draft(lines: LineOf[], set: Row = {}, book = books.main): Promise<Draft> {
        const id = newId()
        const made = lines.map(([of, debit, credit], at) =>
            lineRow(book, id, of, { debit, credit, position: at + 1 })
        )
        const row = { id, book, date: DAY, doc_type: 'journal', origin: 'manual', ...set }
        await owner.connection.write(
            [
                { op: 'insert', collection: ENTRIES, row },
                ...made.map(line => ({ op: 'insert' as const, collection: LINES, row: line })),
            ],
            { jsonFields: new Set() }
        )
        const stored = await server.records.get(ENTRIES, id)
        return { id, revision: Number(stored?.revision), lines: made.map(line => line.id) }
    }

    const post = async ({ id, revision }: Pick<Draft, 'id' | 'revision'>, by = owner) =>
        (await by.connection.call('books.postEntry', { id, revision })) as Posted

    /** SQL on that file, for a row that no write of a record makes. */
    const raw = <T = Row>(text: string, ...values: (string | number | null)[]) =>
        open(database => database.prepare(text).all(...values) as T[])

    async function stop() {
        for (const { connection } of clients.values()) connection.close()
        await stopServer()
    }

    return { server, database: path, books, owner, person, account, draft, post, open, raw, stop }
}

export type Ledger = Awaited<ReturnType<typeof startLedger>>

/**
 * `verifyBook` of the server finds nothing in each book: it runs here on the database file, so a test needs no function
 * of the server. Also the month rows and the totals of all books against sums with SQL of their own, so that a fault of
 * `verifyBook` does not hide a wrong sum.
 */
export async function expectCleanBooks({ raw, database }: Pick<Ledger, 'raw' | 'database'>) {
    expectBalanced({ raw })
    for (const { id } of raw<{ id: string }>('SELECT id FROM books_books')) {
        expect(await checkBook({ database }, id)).toEqual(noDrifts())
    }
}

/** `verifyBook` of the server on the database file. */
export async function checkBook({ database }: Pick<Ledger, 'database'>, book: string) {
    const file = new DatabaseSync(database)
    try {
        file.exec('PRAGMA busy_timeout = 20000')
        const db = {
            sql: async (parts: TemplateStringsArray, ...values: (string | number)[]) =>
                file.prepare(parts.join('?')).all(...values),
        }
        return await verifyBook(db as never, book)
    } finally {
        file.close()
    }
}

/** The month rows are the sums of the posted lines, and the total of each account is the sum of its month rows. */
function expectBalanced({ raw }: { raw: Ledger['raw'] }) {
    const plain = (found: object[]) => found.map(row => ({ ...row }))
    expect(
        plain(
            raw(`SELECT account, period, CAST(debit_total AS TEXT) AS debit,
                     CAST(credit_total AS TEXT) AS credit
                 FROM books_account_balances ORDER BY account, period`)
        )
    ).toEqual(
        plain(
            raw(`SELECT account, substr(date, 1, 7) AS period, CAST(sum(debit) AS TEXT) AS debit,
                     CAST(sum(credit) AS TEXT) AS credit
                 FROM books_journal_lines WHERE posted = 1 GROUP BY account, period
                 ORDER BY account, period`)
        )
    )
    expect(
        plain(
            raw(`SELECT account, CAST(debit_total AS TEXT) AS debit,
                     CAST(credit_total AS TEXT) AS credit
                 FROM books_account_totals ORDER BY account`)
        )
    ).toEqual(
        plain(
            raw(`SELECT account, CAST(sum(debit_total) AS TEXT) AS debit,
                     CAST(sum(credit_total) AS TEXT) AS credit
                 FROM books_account_balances GROUP BY account ORDER BY account`)
        )
    )
}
