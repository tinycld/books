// The drafts of the journal: what a client writes, and what the server makes of it.

import { connect, newId, type Row } from '@ferrobase/client'
import {
    type Client,
    rows,
    settleJobs,
    startCoreServer,
    startWithJobs,
    type TestServer,
    testClients,
    untilPasses,
} from '@tinycld/core/server-test-helpers'
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest'
import { emailOf, OWNER, type PersonName, TEST_ENV } from './test-books'
import { accountRow, lineRow } from './test-ledger'

const ENTRIES = 'books/journal_entries'
const LINES = 'books/journal_lines'
const LOG = 'core/audit_logs'

const CONFLICT =
    'This entry changed after you opened it. Load it again, then review it before you save or post.'
const rejected = (reason: string, message?: string) => ({
    code: 'rejected',
    reason,
    ...(message === undefined ? {} : { message }),
})
const conflict = rejected('conflict_revision', CONFLICT)
const denied = { code: 'rule_denied' }
const noAccess = rejected('book_no_access', 'You do not have access to this book.')
const readOnly = rejected('book_read_only', 'Your access to this book is read-only.')

let server: TestServer
let clients: ReturnType<typeof testClients>
const signedIn = new Map<string, Client>()
const books = { main: '', second: '' }
let cash = ''
let rent = ''

type Write = Parameters<Client['connection']['write']>[0][number]

// The client must not refuse a value that is no text: the server does
function send({ connection }: Client, writes: Write[]) {
    const fields = writes.flatMap(write => Object.keys(write.op === 'insert' ? write.row : {}))
    const set = writes.flatMap(write => Object.keys(write.op === 'update' ? write.set : {}))
    return connection.write(writes, { jsonFields: new Set([...fields, ...set]) })
}

const insertEntry = (row: Row & { id: string }): Write => ({
    op: 'insert',
    collection: ENTRIES,
    row,
})
const insertLine = (row: Row & { id: string }): Write => ({ op: 'insert', collection: LINES, row })
const updateEntry = (id: string, set: Row): Write => ({
    op: 'update',
    collection: ENTRIES,
    id,
    set,
})
const updateLine = (id: string, set: Row): Write => ({ op: 'update', collection: LINES, id, set })
const deleteEntry = (id: string): Write => ({ op: 'delete', collection: ENTRIES, id })
const deleteLine = (id: string): Write => ({ op: 'delete', collection: LINES, id })

async function signedInAs(name: PersonName | 'owner'): Promise<Client> {
    const known = signedIn.get(name)
    if (known !== undefined) return known
    const email = name === 'owner' ? OWNER : emailOf(name)
    const { id, token } = await server.signInAs(email)
    const url = `${server.url.replace(/^http/, 'ws')}/ws`
    const connection = connect({ url, auth: () => token })
    await vi.waitFor(() => expect(connection.status()).toBe('open'), { timeout: 5_000 })
    const client = { id, connection }
    signedIn.set(name, client)
    return client
}

const clientEntry = (set: Row = {}) => ({
    id: newId(),
    book: books.main,
    date: '2030-05-10',
    doc_type: 'journal',
    origin: 'manual',
    ...set,
})

const clientLine = (entry: string, set: Row = {}) => ({
    ...lineRow(books.main, entry, cash),
    ...set,
})

/** A balanced pair of lines, or `count` lines with a debit on each one. */
const pair = (entry: string, amount = 100) => [
    clientLine(entry, { debit: amount, position: 1 }),
    clientLine(entry, { debit: 0, credit: amount, account: rent, position: 2 }),
]
const many = (entry: string, count: number, set: Row = {}) =>
    Array.from({ length: count }, (_, at) => clientLine(entry, { position: at + 1, ...set }))

async function draft(client: Client, lines = pair, set: Row = {}) {
    const entry = clientEntry(set)
    const made = lines(entry.id)
    await send(client, [insertEntry(entry), ...made.map(insertLine)])
    return { id: entry.id, lines: made.map(line => line.id) }
}

const stored = async (id: string) => (await server.records.get(ENTRIES, id)) as Row
const line = async (id: string) => (await server.records.get(LINES, id)) as Row
const linesOf = async (entry: string) =>
    (await rows(await signedInAs('owner'), LINES)).filter(row => row.entry === entry)
const logOf = async (id: string) =>
    (await rows(await signedInAs('owner'), LOG))
        .filter(row => row.resource_id === id)
        .sort((a, b) => String(a.id).localeCompare(String(b.id)))
const lastOf = async (id: string) => (await logOf(id)).at(-1) as Row

/** Puts a draft that a client made in the state of a posted or a void entry, with no hook of a user. */
async function stamp(id: string, status: 'posted' | 'void', number: string) {
    await server.records.update(ENTRIES, id, { status, number })
}

beforeAll(async () => {
    server = await startWithJobs(() => startCoreServer(TEST_ENV))
    clients = testClients(server)
    const owner = await signedInAs('owner')
    const found = await rows(owner, 'books/books')
    books.main = String(found.find(row => row.slug === 'main')?.id)
    books.second = String(found.find(row => row.slug === 'second')?.id)
    cash = (await server.records.create('books/accounts', accountRow(books.main))).id
    rent = (
        await server.records.create(
            'books/accounts',
            accountRow(books.main, {
                name: 'Rent',
                name_key: ':rent',
                full_name: 'Rent',
                type: 'expense',
                detail_type: 'rent_or_lease',
            })
        )
    ).id
    await settleJobs(server)
})

afterAll(async () => {
    for (const { connection } of signedIn.values()) connection.close()
    clients?.close()
    await server?.stop()
})

describe('the save of a draft', () => {
    test('the server sets the fields of a new draft', async () => {
        const keeper = await signedInAs('keeper')
        const { id } = await draft(keeper, pair, { seen: 7 })

        expect(await stored(id)).toMatchObject({
            status: 'draft',
            created_by: keeper.id,
            currency: 'USD',
            total: 100,
            revision: 1,
            seen: 0,
            lines_note: null,
        })
    })

    test('a save of 50 lines adds one to the revision', async () => {
        const keeper = await signedInAs('keeper')
        const { id, lines } = await draft(keeper, entry => many(entry, 50))

        await send(keeper, [
            updateEntry(id, { seen: 1 }),
            ...lines.map(at => updateLine(at, { debit: 200 })),
        ])

        expect(await stored(id)).toMatchObject({ revision: 2, total: 10_000, lines_note: null })
    })

    test('a save of only a memo of a line adds one to the revision', async () => {
        const keeper = await signedInAs('keeper')
        const { id, lines } = await draft(keeper)

        await send(keeper, [
            updateEntry(id, { seen: 1 }),
            updateLine(lines[0] as string, { memo: 'Paper' }),
        ])

        expect(await stored(id)).toMatchObject({ revision: 2, seen: 1 })
    })

    // `seen` of the stale writer is the stored value: the update changes nothing, and still must be refused
    test('a statement one revision behind is refused', async () => {
        const keeper = await signedInAs('keeper')
        const { id } = await draft(keeper)
        await send(keeper, [updateEntry(id, { seen: 1, memo: 'first' })])

        await expect(send(keeper, [updateEntry(id, { seen: 1 })])).rejects.toMatchObject(conflict)
        expect(await stored(id)).toMatchObject({ revision: 2 })
    })

    test('a save on an old revision is refused and changes nothing', async () => {
        const keeper = await signedInAs('keeper')
        const { id, lines } = await draft(keeper)
        await send(keeper, [updateEntry(id, { seen: 1, memo: 'first' })])
        const before = [await stored(id), await linesOf(id), await logOf(id)]

        await expect(
            send(keeper, [
                updateEntry(id, { seen: 1, memo: 'stale' }),
                updateLine(lines[0] as string, { debit: 999 }),
                insertLine(clientLine(id)),
            ])
        ).rejects.toMatchObject(conflict)

        expect([await stored(id), await linesOf(id), await logOf(id)]).toEqual(before)
    })

    test('two saves of two people: the second is refused', async () => {
        const [keeper, manager] = [await signedInAs('keeper'), await signedInAs('manager')]
        const { id } = await draft(keeper)

        await send(manager, [updateEntry(id, { seen: 1, memo: 'of the manager' })])

        await expect(
            send(keeper, [updateEntry(id, { seen: 1, memo: 'of the keeper' })])
        ).rejects.toMatchObject(conflict)
        expect(await stored(id)).toMatchObject({ memo: 'of the manager', revision: 2 })
    })

    test('an update with no statement is refused', async () => {
        const keeper = await signedInAs('keeper')
        const { id } = await draft(keeper)

        await expect(send(keeper, [updateEntry(id, { memo: 'blind' })])).rejects.toMatchObject(
            conflict
        )
    })

    test('a write of only lines with no statement is refused', async () => {
        const keeper = await signedInAs('keeper')
        const { id, lines } = await draft(keeper)
        const before = await linesOf(id)

        for (const write of [
            insertLine(clientLine(id)),
            updateLine(lines[0] as string, { debit: 999 }),
            deleteLine(lines[0] as string),
        ]) {
            await expect(send(keeper, [write])).rejects.toMatchObject(conflict)
        }

        expect(await linesOf(id)).toEqual(before)
        expect(await stored(id)).toMatchObject({ revision: 1, total: 100 })
    })

    test('two updates of the entry in one write are one save', async () => {
        const keeper = await signedInAs('keeper')
        const { id } = await draft(keeper)

        await send(keeper, [
            updateEntry(id, { seen: 1, memo: 'a' }),
            updateEntry(id, { seen: 1, memo: 'b' }),
        ])

        expect(await stored(id)).toMatchObject({ revision: 2, memo: 'b' })
        expect(await logOf(id)).toHaveLength(2)
    })

    test('a person clears no link of a draft', async () => {
        const keeper = await signedInAs('keeper')
        const { id } = await draft(keeper)

        await expect(
            send(keeper, [updateEntry(id, { seen: 1, created_by: null })])
        ).rejects.toMatchObject(denied)
        expect(await stored(id)).toMatchObject({ created_by: keeper.id })
    })

    test('the draft of a person who goes stays as it is', async () => {
        const leaver = await clients.signIn('member')
        await untilPasses(async () =>
            expect(
                (await rows(await signedInAs('owner'), 'books/book_access')).filter(
                    row => row.user === leaver.id
                )
            ).not.toEqual([])
        )
        const { id } = await draft(leaver)
        const before = [await stored(id), await linesOf(id)]

        const admin = await server.signInAs(OWNER)
        const answer = await admin.fetch(`/api/auth/admin/users/${leaver.id}`, {
            method: 'DELETE',
            headers: { 'content-type': 'application/json' },
            body: '{}',
        })
        expect(answer.status).toBe(200)

        expect([await stored(id), await linesOf(id)]).toEqual(before)
    })
})

describe('the total of a draft', () => {
    test('is the sum of the debits', async () => {
        const keeper = await signedInAs('keeper')
        const { id, lines } = await draft(keeper, entry => [
            clientLine(entry, { debit: 300, position: 1 }),
            clientLine(entry, { debit: 0, credit: 100, account: rent, position: 2 }),
        ])
        const [debit, credit] = lines as [string, string]
        const total = async () => (await stored(id)).total
        const save = async (write: Write) =>
            send(keeper, [updateEntry(id, { seen: (await stored(id)).revision }), write])

        expect(await total()).toBe(300)
        await save(updateLine(debit, { debit: 250 }))
        expect(await total()).toBe(250)
        await save(updateLine(credit, { credit: 0, debit: 40 }))
        expect(await total()).toBe(290)
        await save(deleteLine(debit))
        expect(await total()).toBe(40)
        await save(deleteLine(credit))
        expect(await total()).toBe(0)
    })

    test('is held at the largest stored amount, and comes back below it', async () => {
        const keeper = await signedInAs('keeper')
        const { id, lines } = await draft(keeper, entry =>
            many(entry, 10, { debit: 1_000_000_000_000_000 })
        )
        expect((await stored(id)).total).toBe(Number.MAX_SAFE_INTEGER)

        await send(keeper, [updateEntry(id, { seen: 1 }), ...lines.slice(1).map(deleteLine)])

        expect((await stored(id)).total).toBe(1_000_000_000_000_000)
    })
})

describe('the shape of a line', () => {
    const amount = 'Line amounts are whole numbers from 0 to the largest amount.'

    test.each<Row>([
        { debit: -1 },
        { credit: -1 },
        { debit: 1_000_000_000_000_001 },
        { credit: 1_000_000_000_000_001 },
    ])('refuses the amount %o', async set => {
        const keeper = await signedInAs('keeper')
        const { id, lines } = await draft(keeper)
        const writes = [insertLine(clientLine(id, set)), updateLine(lines[0] as string, set)]

        for (const write of writes) {
            await expect(send(keeper, [updateEntry(id, { seen: 1 }), write])).rejects.toMatchObject(
                rejected('line_amount', amount)
            )
        }
    })

    test('an amount that is no whole number is refused', async () => {
        const keeper = await signedInAs('keeper')
        const { id } = await draft(keeper)

        await expect(
            send(keeper, [updateEntry(id, { seen: 1 }), insertLine(clientLine(id, { debit: 1.5 }))])
        ).rejects.toMatchObject({ code: 'invalid_row' })
        expect(await linesOf(id)).toHaveLength(2)
    })

    test('a long memo is refused, of a line and of the entry', async () => {
        const keeper = await signedInAs('keeper')
        const { id } = await draft(keeper)

        for (const write of [
            insertLine(clientLine(id, { memo: 'm'.repeat(1001) })),
            updateEntry(id, { memo: 'm'.repeat(4001) }),
        ]) {
            await expect(send(keeper, [updateEntry(id, { seen: 1 }), write])).rejects.toMatchObject(
                rejected('field_limit')
            )
        }
    })

    test('a line does not move to another entry or book', async () => {
        const keeper = await signedInAs('keeper')
        const first = await draft(keeper)
        const second = await draft(keeper)
        const statements = [updateEntry(first.id, { seen: 1 }), updateEntry(second.id, { seen: 1 })]

        await expect(
            send(keeper, [
                ...statements,
                updateLine(first.lines[0] as string, { entry: second.id }),
            ])
        ).rejects.toMatchObject(
            rejected('line_fixed', 'A line cannot move to another journal entry.')
        )
        expect((await line(first.lines[0] as string)).entry).toBe(first.id)
    })

    test('line 1,001 is refused', async () => {
        const keeper = await signedInAs('keeper')
        const tooMany = rejected('post_lines', 'A journal entry can have at most 1000 lines.')
        const entry = clientEntry()

        await expect(
            send(keeper, [insertEntry(entry), ...many(entry.id, 1001).map(insertLine)])
        ).rejects.toMatchObject(tooMany)
        expect(await server.records.get(ENTRIES, entry.id)).toBeNull()

        const { id } = await draft(keeper, of => many(of, 1000))
        await expect(
            send(keeper, [updateEntry(id, { seen: 1 }), insertLine(clientLine(id))])
        ).rejects.toMatchObject(tooMany)
        expect(await stored(id)).toMatchObject({ revision: 1, total: 100_000 })
    })
})

describe('the days of a draft', () => {
    test.each([
        ['2030-02-30', 'Date: "2030-02-30" is not a date in YYYY-MM-DD form.'],
        ['1899-12-31', 'Date: "1899-12-31" is before 1900, the first year Books accepts.'],
    ])('refuses the date %s', async (date, message) => {
        const keeper = await signedInAs('keeper')
        const { id } = await draft(keeper)

        for (const write of [
            insertEntry(clientEntry({ date })),
            updateEntry(id, { seen: 1, date }),
        ]) {
            await expect(send(keeper, [write])).rejects.toMatchObject(
                rejected('post_date', message)
            )
        }
    })

    test('the day of the auto-reverse is a real day, and an empty one is none', async () => {
        const keeper = await signedInAs('keeper')
        const { id } = await draft(keeper, pair, { auto_reverse_on: '2030-06-01' })

        await expect(
            send(keeper, [updateEntry(id, { seen: 1, auto_reverse_on: 'soon' })])
        ).rejects.toMatchObject(
            rejected(
                'post_auto_reverse',
                'Auto-reverse date: "soon" is not a date in YYYY-MM-DD form.'
            )
        )
        await send(keeper, [updateEntry(id, { seen: 1, auto_reverse_on: '' })])
        expect((await stored(id)).auto_reverse_on).toBeNull()
    })
})

describe('what a client may start and change', () => {
    test('an opening balance entry is no transfer', async () => {
        const keeper = await signedInAs('keeper')

        await expect(
            send(keeper, [
                insertEntry(clientEntry({ origin: 'opening_balance', doc_type: 'transfer' })),
            ])
        ).rejects.toMatchObject(
            rejected('entry_start', 'An opening balance entry cannot be a transfer.')
        )
    })

    test('the type, the origin and the replaced entry of a draft are fixed', async () => {
        const keeper = await signedInAs('keeper')
        const { id } = await draft(keeper)
        const other = await draft(keeper)
        await stamp(other.id, 'posted', '80')

        const sets: Row[] = [
            { doc_type: 'transfer' },
            { origin: 'opening_balance' },
            { replaces: other.id },
        ]
        for (const set of sets) {
            await expect(
                send(keeper, [updateEntry(id, { seen: 1, ...set })])
            ).rejects.toMatchObject(rejected('field_fixed', 'This field cannot change.'))
        }
    })

    test('a correction replaces a posted entry of its own kind', async () => {
        const keeper = await signedInAs('keeper')
        const target = async (set: Row = {}) => {
            const { id } = await draft(keeper)
            await server.records.update(ENTRIES, id, set)
            return id
        }
        const refusals: [Row, Row, string, string][] = [
            [
                {},
                {},
                'entry_start',
                'The entry this one replaces is a draft. Post it first, or edit the draft itself.',
            ],
            [
                { status: 'void', number: '81' },
                {},
                'correct_target',
                'Journal entry 81 is void and cannot be edited.',
            ],
            [
                { status: 'posted', number: '82', origin: 'void_reversal' },
                {},
                'correct_target',
                'Journal entry 82 records a void and cannot be edited.',
            ],
            [
                { status: 'posted', number: '83' },
                { doc_type: 'transfer' },
                'correct_target',
                'A correction must have the same document type as the entry it replaces.',
            ],
            [
                { status: 'posted', number: '84', origin: 'opening_balance' },
                {},
                'correct_target',
                'An opening balance entry can be edited only on the Opening balances screen.',
            ],
            [
                { status: 'posted', number: '85', origin: 'reversal' },
                {},
                'correct_target',
                'A correction must have the same origin as the entry it replaces.',
            ],
            [
                { status: 'posted', number: '86', origin: 'document', doc_type: 'invoice' },
                {},
                'entry_start',
                'Invoice 86 is changed from its invoice: use Edit or Void there.',
            ],
        ]
        for (const [was, set, reason, message] of refusals) {
            const replaces = await target(was)
            await expect(
                send(keeper, [insertEntry(clientEntry({ replaces, ...set }))]),
                message
            ).rejects.toMatchObject(rejected(reason, message))
        }

        const replaces = await target({ status: 'posted', number: '87' })
        const correction = await draft(keeper, pair, { replaces })
        expect(await stored(correction.id)).toMatchObject({ replaces, status: 'draft' })
        await send(keeper, [deleteEntry(correction.id)])
        expect(await server.records.get(ENTRIES, correction.id)).toBeNull()
        expect(await stored(replaces)).toMatchObject({ status: 'posted' })
    })
})

describe.each([
    {
        status: 'posted' as const,
        entry: 'Journal entry 12 is posted and cannot change (memo). Void it, or edit it to post a correction.',
        removal: 'Journal entry 12 is posted and cannot be deleted. Void it instead.',
        lines: 'Journal entry 12 is posted, so its lines cannot change. Void the entry or edit it instead.',
        number: '12',
    },
    {
        status: 'void' as const,
        entry: 'Journal entry 13 is void and cannot change.',
        removal: 'Journal entry 13 is void and cannot be deleted.',
        lines: 'Journal entry 13 is void, so its lines cannot change.',
        number: '13',
    },
])('a $status entry', ({ status, number, ...messages }) => {
    let id = ''
    let lines: string[] = []

    beforeAll(async () => {
        const made = await draft(await signedInAs('keeper'))
        id = made.id
        lines = made.lines
        await stamp(id, status, number)
    })

    test('does not change and is not deleted', async () => {
        const keeper = await signedInAs('keeper')
        const before = await stored(id)

        await expect(
            send(keeper, [updateEntry(id, { seen: 1, memo: 'rewritten' })])
        ).rejects.toMatchObject(rejected('entry_fixed', messages.entry))
        await expect(send(keeper, [deleteEntry(id)])).rejects.toMatchObject(
            rejected('entry_fixed', messages.removal)
        )
        expect(await stored(id)).toEqual(before)
    })

    test('takes a save that changes nothing', async () => {
        const keeper = await signedInAs('keeper')
        const before = await stored(id)

        await send(keeper, [updateEntry(id, { memo: before.memo as string })])

        expect(await stored(id)).toEqual(before)
    })

    test('keeps its lines', async () => {
        const keeper = await signedInAs('keeper')
        const before = await linesOf(id)

        for (const write of [
            insertLine(clientLine(id)),
            updateLine(lines[0] as string, { memo: 'x' }),
            deleteLine(lines[0] as string),
        ]) {
            await expect(send(keeper, [write])).rejects.toMatchObject(
                rejected('line_fixed', messages.lines)
            )
        }
        expect(await linesOf(id)).toEqual(before)
    })
})

describe('the log', () => {
    test('has one entry for one save, with the changed fields and the changed lines', async () => {
        const keeper = await signedInAs('keeper')
        const { id, lines } = await draft(keeper, pair, { memo: 'May' })
        const [debit, credit] = lines as [string, string]

        expect(await logOf(id)).toHaveLength(1)
        expect(await lastOf(id)).toMatchObject({
            verb: 'created',
            resource_type: ENTRIES,
            resource_label: 'Draft journal entry 2030-05-10',
            actor: keeper.id,
            metadata: {
                book: books.main,
                changes: {
                    date: { old: null, new: '2030-05-10' },
                    memo: { old: null, new: 'May' },
                },
                lines: {
                    others: 0,
                    lines: [
                        { op: 'create', position: 1, account: cash, debit: 100, credit: 0 },
                        { op: 'create', position: 2, account: rent, debit: 0, credit: 100 },
                    ],
                },
            },
        })

        await send(keeper, [
            updateEntry(id, { seen: 1, memo: 'June' }),
            updateLine(debit, { memo: 'Paper' }),
            deleteLine(credit),
        ])

        expect(await logOf(id)).toHaveLength(2)
        expect(await lastOf(id)).toMatchObject({
            verb: 'updated',
            metadata: {
                book: books.main,
                changes: { memo: { old: 'May', new: 'June' } },
                lines: {
                    others: 0,
                    lines: [
                        {
                            op: 'update',
                            position: 1,
                            account: cash,
                            debit: 100,
                            memo: 'Paper',
                            old: { position: 1, account: cash, debit: 100, credit: 0, memo: '' },
                        },
                        { op: 'delete', position: 2, account: rent, credit: 100 },
                    ],
                },
            },
        })

        await send(keeper, [deleteEntry(id)])

        expect(await logOf(id)).toHaveLength(3)
        expect(await lastOf(id)).toMatchObject({
            verb: 'deleted',
            resource_label: 'Draft journal entry 2030-05-10',
            metadata: {
                book: books.main,
                changes: { memo: { old: 'June', new: null } },
                lines: null,
            },
        })
    })

    test('has no entry for a save that changes nothing', async () => {
        const keeper = await signedInAs('keeper')
        const { id, lines } = await draft(keeper)

        await send(keeper, [
            updateEntry(id, { seen: 1 }),
            updateLine(lines[0] as string, { debit: 100 }),
        ])

        expect(await logOf(id)).toHaveLength(1)
    })

    test('names 50 lines of a save of 60, and counts 10', async () => {
        const keeper = await signedInAs('keeper')
        const { id } = await draft(keeper, entry => many(entry, 60))

        const { metadata } = await lastOf(id)
        const note = (metadata as { lines: { lines: Row[]; others: number } }).lines
        expect(note.others).toBe(10)
        expect(note.lines.map(row => row.position)).toEqual(
            Array.from({ length: 50 }, (_, at) => at + 1)
        )
    })

    // The note of the save is a field of the entry, and it has a limit in bytes
    test('takes 50 changed lines with the longest memos', async () => {
        const keeper = await signedInAs('keeper')
        const memo = '\u0001'.repeat(1000)
        const { id, lines } = await draft(keeper, entry => many(entry, 50, { memo }))

        await send(keeper, [
            updateEntry(id, { seen: 1 }),
            ...lines.map(at => updateLine(at, { memo: '\u0002'.repeat(1000) })),
        ])

        const { metadata } = await lastOf(id)
        const [first] = (metadata as { lines: { lines: Row[] } }).lines.lines
        expect(first?.memo).toBe('\u0002'.repeat(80))
    })

    test('has one entry for the delete of a draft with 1,000 lines', async () => {
        const keeper = await signedInAs('keeper')
        const { id } = await draft(keeper, entry => many(entry, 1000))

        await send(keeper, [deleteEntry(id)])

        expect(await linesOf(id)).toEqual([])
        expect((await logOf(id)).map(row => row.verb)).toEqual(['created', 'deleted'])
    })
})

describe('a person whose right ended before the rows followed', () => {
    const ACCESS = 'books/book_access'
    const accessOf = async (client: Client, book: string) =>
        (await rows(client, ACCESS)).find(row => row.user === client.id && row.book === book)

    /**
     * Runs the change that ends the right, waits for the job, and puts the old access row back with full authority. That
     * is the state before the job.
     */
    async function beforeTheRowsFollow(
        client: Client,
        book: string,
        change: () => Promise<unknown>
    ) {
        const old = await accessOf(client, book)
        if (old === undefined) throw new Error('the person has no access row')
        const { user, level, can_write, is_admin, is_books_admin } = old
        const values = { user, book, level, can_write, is_admin, is_books_admin }
        await change()
        await settleJobs(server)
        const now = await accessOf(client, book)
        if (now === undefined) await server.records.create(ACCESS, { id: newId(), ...values })
        else await server.records.update(ACCESS, String(now.id), values)
    }

    /** Each kind of write of a draft and of its lines, by a person who made the draft. */
    async function refusesAll(
        client: Client,
        made: { id: string; lines: string[] },
        book: string,
        refusal: object
    ) {
        const entry = clientEntry({ book })
        const before = [await stored(made.id), await linesOf(made.id)]
        for (const writes of [
            [insertEntry(entry)],
            [updateEntry(made.id, { seen: 1, memo: 'late' })],
            [deleteEntry(made.id)],
            [updateLine(made.lines[0] as string, { debit: 900 })],
            [deleteLine(made.lines[0] as string)],
        ]) {
            await expect(send(client, writes)).rejects.toMatchObject(refusal)
        }
        expect([await stored(made.id), await linesOf(made.id)]).toEqual(before)
        expect(await server.records.get(ENTRIES, entry.id)).toBeNull()
    }

    test('the default level of a book is lowered: no draft and no line', async () => {
        const keeper = await signedInAs('keeper')
        const made = await draft(keeper)
        const level = (default_level: string) =>
            server.records.update('books/books', books.main, { default_level })
        try {
            await beforeTheRowsFollow(keeper, books.main, () => level('read_only'))
            await refusesAll(keeper, made, books.main, readOnly)
        } finally {
            await level('bookkeeper')
            await settleJobs(server)
        }
    })

    test('a removed admin writes no draft and no line', async () => {
        const admin = await clients.signIn('admin')
        const account = await server.records.create('books/accounts', accountRow(books.second))
        const ofSecond = (entry: string) => [
            lineRow(books.second, entry, account.id, { position: 1 }),
        ]
        await untilPasses(async () =>
            expect((await rows(admin, 'books/books')).map(row => row.id)).toContain(books.second)
        )
        await settleJobs(server)
        const made = await draft(admin, ofSecond, { book: books.second })
        // A member has no default level in this book
        await beforeTheRowsFollow(admin, books.second, () =>
            server.records.update('users', admin.id, { role: 'member' })
        )

        await refusesAll(admin, made, books.second, noAccess)
    })

    test('an archived book takes no draft', async () => {
        const manager = await signedInAs('manager')
        const made = await draft(manager)
        const archive = (archived: boolean) =>
            server.records.update('books/books', books.main, { archived })
        try {
            await beforeTheRowsFollow(manager, books.main, () => archive(true))
            await refusesAll(manager, made, books.main, readOnly)
        } finally {
            await archive(false)
            await settleJobs(server)
        }
    })

    test('read-only package access writes no line', async () => {
        const limited = await signedInAs('limited')
        const made = await draft(limited)
        const before = await linesOf(made.id)
        const owner = await signedInAs('owner')
        await beforeTheRowsFollow(limited, books.main, () =>
            send(owner, [
                {
                    op: 'insert',
                    collection: 'core/org_pkg_access',
                    row: { id: newId(), user: limited.id, pkg: 'books', access: 'readonly' },
                },
            ])
        )

        await expect(
            send(limited, [updateLine(made.lines[0] as string, { debit: 900 })])
        ).rejects.toMatchObject(readOnly)
        await expect(send(limited, [updateEntry(made.id, { seen: 1 })])).rejects.toMatchObject(
            rejected('package_read_only')
        )
        expect(await linesOf(made.id)).toEqual(before)
    })
})
