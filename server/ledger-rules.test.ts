import { globSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { connect, newId, type Row } from '@ferrobase/client'
import {
    type Client,
    denied,
    rows,
    startCoreServer,
    type TestServer,
    unseen,
} from '@tinycld/core/server-test-helpers'
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest'
import schema from '../schema'
import { ACCOUNT_NAME_TAKEN, ACCOUNT_NUMBER_TAKEN } from '../shared/account-messages'
import { ACCOUNT_TYPES } from '../shared/account-types'
import { emailOf, OWNER, type PersonName, TEST_ENV } from './test-books'
import {
    accountRow,
    balanceRow,
    entryRow,
    lineRow,
    repairRow,
    totalRow,
    writeLedger,
} from './test-ledger'

const ACCOUNTS = 'books/accounts'
const ENTRIES = 'books/journal_entries'
const LINES = 'books/journal_lines'

/** The fields that a client writes. Each other field of the three collections is of the server. */
const CLIENT_FIELDS = {
    accounts: [
        'book',
        'parent',
        'name',
        'number',
        'type',
        'detail_type',
        'description',
        'inactive',
        'form_1099_box',
    ],
    journal_entries: [
        'book',
        'date',
        'doc_type',
        'origin',
        'memo',
        'auto_reverse_on',
        'seen',
        'replaces',
    ],
    journal_lines: [
        'book',
        'entry',
        'account',
        'customer',
        'vendor',
        'debit',
        'credit',
        'memo',
        'position',
    ],
}

let server: TestServer
const clients = new Map<string, Client>()
let book = ''
let ledger: Awaited<ReturnType<typeof writeLedger>>

async function signedIn(email: string): Promise<Client> {
    const known = clients.get(email)
    if (known !== undefined) return known
    const { id, token } = await server.signInAs(email)
    const url = `${server.url.replace(/^http/, 'ws')}/ws`
    const connection = connect({ url, auth: () => token })
    const client = { id, connection }
    clients.set(email, client)
    await vi.waitFor(() => expect(connection.status()).toBe('open'), { timeout: 5_000 })
    return client
}

const owner = () => signedIn(OWNER)
const person = (name: PersonName) => signedIn(emailOf(name))

type Write = Parameters<Client['connection']['write']>[0][number]
type Values = Row

const insertOf = (collection: string, row: Values & { id: string }): Write => ({
    op: 'insert',
    collection,
    row,
})
const updateOf = (collection: string, id: string, set: Values): Write => ({
    op: 'update',
    collection,
    id,
    set,
})

// The client must not refuse a value that is no text: the server does
function send({ connection }: Client, writes: Write[]) {
    const fields = writes.flatMap(write => Object.keys(write.op === 'insert' ? write.row : {}))
    const set = writes.flatMap(write => Object.keys(write.op === 'update' ? write.set : {}))
    return connection.write(writes, { jsonFields: new Set([...fields, ...set]) })
}

const stored = async (collection: string, id: string) =>
    (await server.records.get(collection, id)) as Row

// The directory of the server, for the one test that opens its database file
const serverTmp = mkdtempSync(join(tmpdir(), 'books-ledger-'))
let databasePath = ''

async function startInOwnDirectory() {
    const before = process.env.TMPDIR
    process.env.TMPDIR = serverTmp
    try {
        const started = await startCoreServer(TEST_ENV)
        const [path] = globSync(join(serverTmp, '*/db/data.sqlite'))
        databasePath = path ?? ''
        return started
    } finally {
        if (before === undefined) delete process.env.TMPDIR
        else process.env.TMPDIR = before
    }
}

beforeAll(async () => {
    server = await startInOwnDirectory()
    book = String((await rows(await owner(), 'books/books')).find(row => row.slug === 'main')?.id)
    ledger = await writeLedger(server, book)
})

afterAll(async () => {
    for (const { connection } of clients.values()) connection.close()
    await server?.stop()
    rmSync(serverTmp, { recursive: true, force: true })
})

// A row that a client would send: with no field of the server, else a field rule refuses it first
const clientAccount = () => ({
    id: newId(),
    book,
    name: `Mine ${newId()}`,
    type: 'bank',
    detail_type: 'checking',
})
const clientEntry = () => ({
    id: newId(),
    book,
    date: '2030-05-10',
    doc_type: 'journal',
    origin: 'manual',
})
const clientLine = () =>
    lineRow(book, String(ledger.journal_entries.id), String(ledger.accounts.id))

describe('the fields', () => {
    test.each(
        Object.entries(CLIENT_FIELDS)
    )('%s: a client writes these fields only', (name, expected) => {
        const fields = Object.entries(schema.compiled.collections[name]?.fields ?? {})
        const open = fields.filter(([, field]) => field.write === undefined).map(([key]) => key)
        expect(open.sort()).toEqual([...expected].sort())
    })

    test.each([
        'account_balances',
        'account_totals',
        'repair_runs',
    ])('%s has no rule for a write', name => {
        const { create, update, delete: remove } = schema.compiled.collections[name]?.rules ?? {}
        expect([create, update, remove]).toEqual([null, null, null])
    })

    test('the types of an account are those of the shared list', () => {
        const type = schema.compiled.collections.accounts?.fields.type
        expect(type?.type === 'enum' && type.values).toEqual(ACCOUNT_TYPES.map(({ key }) => key))
    })
})

/** A person with the right to write in the book writes these. */
const WRITTEN = new Set(['accounts', 'journal_entries', 'journal_lines'])

// A rule for a write comes with the live check of that write
describe('no client writes the ledger', () => {
    const rowsOfAll = () => ({
        accounts: clientAccount(),
        journal_entries: clientEntry(),
        journal_lines: clientLine(),
        account_balances: balanceRow(book, ledger.accounts.id, { period: '2030-06' }),
        account_totals: totalRow(book, ledger.accounts.id),
        repair_runs: repairRow(book),
    })

    test.each([
        'owner',
        'manager',
        'keeper',
        'reader',
    ] as const)('%s writes nothing', async name => {
        const client = name === 'owner' ? await owner() : await person(name)
        for (const [collection, row] of Object.entries(rowsOfAll())) {
            if (name !== 'reader' && WRITTEN.has(collection)) continue
            const address = `books/${collection}`
            const there = ledger[collection as keyof typeof ledger]
            const before = await stored(address, there.id)
            await expect(send(client, [insertOf(address, row)]), address).rejects.toMatchObject(
                denied
            )
            // A row that the user cannot read is not there for a write
            const isHidden =
                collection === 'repair_runs' && (name === 'keeper' || name === 'reader')
            for (const write of [
                updateOf(address, there.id, { book: newId() }),
                { op: 'delete' as const, collection: address, id: there.id },
            ]) {
                await expect(send(client, [write]), address).rejects.toMatchObject(
                    isHidden ? unseen : denied
                )
            }
            expect(await server.records.get(address, row.id), address).toBeNull()
            expect(await stored(address, there.id), address).toEqual(before)
        }
    })
})

describe('no client writes a field of the server', () => {
    const STAMP = Date.UTC(2030, 4, 10)
    /** A value that a client would send, for each field of the server. */
    const values = (user: string): Record<keyof typeof CLIENT_FIELDS, Values> => ({
        accounts: { name_key: ':other', full_name: 'Other', currency: 'EUR' },
        journal_entries: {
            status: 'posted',
            document: newId(),
            card_payment: true,
            number: '12',
            sequence: 12,
            number_key: 12,
            reversal_key: newId(),
            opening_key: book,
            // Not 100: that is the stored total of the entry of `writeLedger`, and a field rule refuses a change only
            total: 999,
            revision: 3,
            lines_note: { lines: [] },
            currency: 'EUR',
            reverses: ledger.journal_entries.id,
            posted_at: STAMP,
            voided_at: STAMP,
            posted_by: user,
            voided_by: user,
            created_by: user,
            close_override: newId(),
        },
        journal_lines: {
            posted: true,
            date: '2030-05-10',
            currency: 'EUR',
            card_payment: true,
            doc_type: 'expense',
            reverses_line: ledger.journal_lines.id,
        },
    })

    test.each(
        Object.keys(CLIENT_FIELDS) as (keyof typeof CLIENT_FIELDS)[]
    )('%s: on a create and on an update, also an owner', async name => {
        const admin = await owner()
        const address = `books/${name}`
        const fields = values(admin.id)[name]
        const there = ledger[name]
        const before = await stored(address, there.id)
        const compiled = Object.entries(schema.compiled.collections[name]?.fields ?? {})
        const ofServer = compiled.filter(([, field]) => field.write !== undefined)
        expect(Object.keys(fields).sort()).toEqual(ofServer.map(([key]) => key).sort())
        const rowOf = {
            accounts: clientAccount,
            journal_entries: clientEntry,
            journal_lines: clientLine,
        }[name]
        for (const [field, value] of Object.entries(fields)) {
            const row = { ...rowOf(), [field]: value }
            await expect(send(admin, [insertOf(address, row)]), field).rejects.toMatchObject(denied)
            const write = updateOf(address, there.id, { [field]: value })
            await expect(send(admin, [write]), field).rejects.toMatchObject(denied)
            expect(await server.records.get(address, row.id), field).toBeNull()
        }
        expect(await stored(address, there.id)).toEqual(before)
    })

    // Without this, a write that something else refuses would pass each test above
    test('the same writes of a draft with no field of the server pass', async () => {
        const admin = await owner()
        // A write of a draft states the revision that the writer saw
        const statement = async (set: Values = {}) => {
            const { revision } = await stored(ENTRIES, ledger.journal_entries.id)
            return updateOf(ENTRIES, ledger.journal_entries.id, { ...set, seen: revision })
        }
        const entry = clientEntry()
        await send(admin, [insertOf(ENTRIES, entry)])
        await send(admin, [await statement({ memo: 'control' })])
        const line = clientLine()
        await send(admin, [await statement(), insertOf(LINES, line)])
        await send(admin, [
            await statement(),
            updateOf(LINES, ledger.journal_lines.id, { memo: 'control' }),
        ])
        expect(await stored(ENTRIES, entry.id)).toMatchObject({ status: 'draft' })
        expect(await stored(LINES, line.id)).toMatchObject({ posted: false })
        expect(await stored(LINES, ledger.journal_lines.id)).toMatchObject({ memo: 'control' })
    })

    // The control of each refusal above: the field is the one cause of it
    test.each([
        'name_key',
        'full_name',
        'currency',
    ])('accounts: the same write without %s passes', async field => {
        const admin = await owner()
        const value = values(admin.id).accounts[field]
        const row = clientAccount()
        const withField = insertOf(ACCOUNTS, { ...row, [field]: value })
        await expect(send(admin, [withField])).rejects.toMatchObject(denied)
        await send(admin, [insertOf(ACCOUNTS, row)])
        const before = await stored(ACCOUNTS, row.id)
        const set = { description: 'changed' }
        const refused = updateOf(ACCOUNTS, row.id, { ...set, [field]: value })
        await expect(send(admin, [refused])).rejects.toMatchObject(denied)
        expect(await stored(ACCOUNTS, row.id)).toEqual(before)
        await send(admin, [updateOf(ACCOUNTS, row.id, set)])
        expect(await stored(ACCOUNTS, row.id)).toMatchObject({ ...set, [field]: before[field] })
    })

    test('one write with a stamp on a line changes nothing', async () => {
        const admin = await owner()
        const { id } = ledger.journal_lines
        await expect(
            send(admin, [
                updateOf(LINES, id, { debit: 900 }),
                updateOf(LINES, id, { posted: true }),
            ])
        ).rejects.toMatchObject(denied)
        expect(await stored(LINES, id)).toMatchObject({ debit: 100, posted: false })
    })

    test('a posted entry keeps who made and posted it, and its reversal takes no line', async () => {
        const admin = await owner()
        const keeper = (await person('keeper')).id
        const posted = await server.records.create(
            ENTRIES,
            entryRow(book, { status: 'posted', created_by: keeper, posted_by: keeper })
        )
        const writes: Values[] = [
            { posted_by: null },
            { created_by: null },
            { posted_by: admin.id },
            { posted_by: null, memo: 'rewritten' },
        ]
        for (const set of writes) {
            const write = updateOf(ENTRIES, posted.id, set)
            await expect(send(admin, [write])).rejects.toMatchObject(denied)
        }
        expect(await stored(ENTRIES, posted.id)).toMatchObject({
            posted_by: keeper,
            created_by: keeper,
        })
        const reversal = await server.records.create(
            ENTRIES,
            entryRow(book, {
                status: 'posted',
                origin: 'reversal',
                reverses: posted.id,
                reversal_key: posted.id,
            })
        )
        const line = lineRow(book, reversal.id, ledger.accounts.id)
        await expect(send(admin, [insertOf(LINES, line)])).rejects.toMatchObject({
            code: 'rejected',
            reason: 'line_fixed',
        })
        expect(await server.records.get(LINES, line.id)).toBeNull()
    })
})

describe('what a client makes', () => {
    const create = async (client: Client, set: Values) => {
        const row = { ...clientEntry(), ...set }
        await send(client, [insertOf(ENTRIES, row)])
        return stored(ENTRIES, row.id)
    }

    test('a client makes only a journal or a transfer, manual or opening', async () => {
        const admin = await owner()
        const refused: Values[] = [
            { origin: 'reversal' },
            { origin: 'auto_reversal' },
            { origin: 'void_reversal' },
            { origin: 'document' },
            { doc_type: 'invoice' },
        ]
        for (const set of refused) {
            await expect(create(admin, set)).rejects.toMatchObject(denied)
        }
        const permitted: Values[] = [
            { origin: 'manual' },
            { origin: 'opening_balance' },
            { doc_type: 'transfer' },
        ]
        for (const set of permitted) {
            await expect(create(admin, set)).resolves.toMatchObject(set)
        }
    })

    test('the right to write is the right in the book of the row', async () => {
        const books = await rows(await owner(), 'books/books')
        const second = String(books.find(row => row.slug === 'second')?.id)
        const keeper = await person('keeper')

        await expect(create(keeper, {})).resolves.toMatchObject({ book })
        await expect(create(keeper, { book: second })).rejects.toMatchObject(denied)
        await expect(create(await person('reader'), {})).rejects.toMatchObject(denied)
        await expect(create(await person('other'), { book: second })).resolves.toMatchObject({
            book: second,
        })
    })
})

describe('the keys of the ledger', () => {
    // The refusal names the fields of the unique index
    const clash = (fields: string) => `another row holds this value of the unique fields ${fields}`
    const create = (collection: string, row: Values) => server.records.create(collection, row)
    const otherBook = async () =>
        String((await rows(await owner(), 'books/books')).find(row => row.slug === 'second')?.id)

    test('two drafts have no number and do not clash', async () => {
        const drafts = [
            await create(ENTRIES, entryRow(book)),
            await create(ENTRIES, entryRow(book)),
        ]
        for (const draft of drafts) {
            expect(draft).toMatchObject({
                status: 'draft',
                number_key: null,
                reversal_key: null,
                opening_key: null,
                total: 0,
                revision: 1,
            })
        }
    })

    test.each([
        { field: 'number_key', value: 7, index: 'book, doc_type, number_key' },
        { field: 'reversal_key', value: newId(), index: 'reversal_key' },
    ])('one posted entry holds a $field', async ({ field, value, index }) => {
        const set = { status: 'posted', [field]: value }
        await create(ENTRIES, entryRow(book, set))
        await expect(create(ENTRIES, entryRow(book, set))).rejects.toThrow(clash(index))
    })

    test('an account number and a name are once in one book', async () => {
        const row = { name: 'Rent', name_key: ':rent', full_name: 'Rent', number: '6000' }
        await create(ACCOUNTS, accountRow(book, row))
        // The hook refuses before the unique index, which no write of the server can thus reach
        await expect(
            create(ACCOUNTS, accountRow(book, { ...row, number: '6001' }))
        ).rejects.toThrow(ACCOUNT_NAME_TAKEN)
        await expect(
            create(ACCOUNTS, accountRow(book, { ...row, name: 'Rent 2' }))
        ).rejects.toThrow(ACCOUNT_NUMBER_TAKEN)
        await create(ACCOUNTS, accountRow(await otherBook(), row))
    })

    // The create hook gives the key, and it refuses a second opening entry before the index
    test('one entry holds an opening_key also with no hook', async () => {
        const first = await create(ENTRIES, entryRow(book))
        const second = await create(ENTRIES, entryRow(book))
        const database = new DatabaseSync(databasePath)
        try {
            database.exec('PRAGMA busy_timeout = 20000')
            const set = database.prepare(
                `UPDATE "books_journal_entries" SET "opening_key" = ? WHERE "id" = ?`
            )
            const key = newId()
            set.run(key, first.id)
            expect(() => set.run(key, second.id)).toThrow(
                'UNIQUE constraint failed: books_journal_entries.opening_key'
            )
        } finally {
            database.close()
        }
    })

    // A write to the database file passes no hook, so only the indexes can refuse it
    test('the unique indexes hold the name and the number also with no hook', async () => {
        const held = { name: 'Held name', name_key: ':held name', full_name: 'Held name' }
        await create(ACCOUNTS, accountRow(book, { ...held, number: '6100' }))
        const other = accountRow(book, { name: 'Other', number: '6101' })
        await create(ACCOUNTS, other)
        const database = new DatabaseSync(databasePath)
        try {
            database.exec('PRAGMA busy_timeout = 20000')
            const set = (column: 'name_key' | 'number') =>
                database.prepare(`UPDATE "books_accounts" SET "${column}" = ? WHERE "id" = ?`)
            expect(() => set('name_key').run(':held name', other.id)).toThrow(
                'UNIQUE constraint failed: books_accounts.book, books_accounts.name_key'
            )
            expect(() => set('number').run('6100', other.id)).toThrow(
                'UNIQUE constraint failed: books_accounts.book, books_accounts.number'
            )
        } finally {
            database.close()
        }
    })

    test('an account has one row for a month and one total', async () => {
        const { id } = ledger.accounts
        await expect(create('books/account_balances', balanceRow(book, id))).rejects.toThrow(
            clash('account, period')
        )
        await expect(create('books/account_totals', totalRow(book, id))).rejects.toThrow(
            clash('account')
        )
    })

    test('an account with a line stays, and the lines of a draft go with it', async () => {
        // Its own account, with no balance and no total: only the line can hold it
        const name = `Held ${newId()}`
        const row = accountRow(book, { name, name_key: `:${name}`, full_name: name })
        const account = await create(ACCOUNTS, row)
        const entry = await create(ENTRIES, entryRow(book))
        const line = await create(LINES, lineRow(book, entry.id, account.id))
        await expect(server.records.delete(ACCOUNTS, account.id)).rejects.toThrow()
        await server.records.delete(ENTRIES, entry.id)
        expect(await server.records.get(LINES, String(line.id))).toBeNull()
        await server.records.delete(ACCOUNTS, account.id)
    })

    // The delete of a book deletes its overrides, and each one asks for the entries that name it
    test('the entries of an override are found by an index', () => {
        const { indexes } = schema.compiled.collections.journal_entries ?? {}
        expect(indexes?.map(index => index.fields)).toContainEqual(['close_override'])
    })
})
