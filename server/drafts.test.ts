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
import { accountRow, entryRow, lineRow } from './test-ledger'
import { customerRow, vendorRow } from './test-masters'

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

/** Puts a draft that a client made in the state of a posted or a void entry. Only the void makes an entry void. */
async function stamp(id: string, status: 'posted' | 'void', number: string) {
    // A post stamps each line. The entry is a draft here, so a record write does the same
    for (const line of await linesOf(id)) {
        await server.records.update(LINES, String(line.id), { posted: true, date: line.date })
    }
    await server.records.update(ENTRIES, id, { status: 'posted', number })
    if (status === 'posted') return
    const owner = await signedInAs('owner')
    await owner.connection.call('books.voidEntry', { id })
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
                detail_type: 'rent_lease',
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
            if (set.status === 'void') await stamp(id, 'void', String(set.number))
            else await server.records.update(ENTRIES, id, set)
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
            // Also the delete of a line that a line of the void reversal names by a relation
            await expect(send(keeper, [write]), write.op).rejects.toMatchObject(
                rejected('line_fixed', messages.lines)
            )
        }
        expect(await linesOf(id)).toEqual(before)
    })
})

describe('a record write of the status', () => {
    /** A posted entry, with no reversal. */
    async function postedEntry(number: string) {
        const { id } = await draft(await signedInAs('keeper'))
        await stamp(id, 'posted', number)
        return id
    }
    interface Forged {
        book?: string
        status?: 'draft' | 'posted'
        /** The lines of the reversal: by default those of the entry with the sides changed */
        lines?: (mirror: Row[]) => Row[]
    }

    /** A void reversal as server code can write one. */
    async function reversalFor(id: string, forged: Forged = {}) {
        const { book = books.main, status = 'posted', lines = (mirror: Row[]) => mirror } = forged
        const entry = entryRow(book, { origin: 'void_reversal', reverses: id })
        await server.records.create(ENTRIES, entry)
        const mirror = (await linesOf(id)).map(line => ({
            account: line.account,
            customer: line.customer,
            vendor: line.vendor,
            debit: line.credit,
            credit: line.debit,
            position: line.position,
        }))
        for (const line of lines(mirror)) {
            const { account, ...set } = line
            await server.records.create(LINES, lineRow(book, entry.id, String(account), set as Row))
        }
        if (status === 'posted') await server.records.update(ENTRIES, entry.id, { status })
        return entry.id
    }
    const voidWrite = (id: string, set: Row = {}) =>
        server.records.update(ENTRIES, id, { status: 'void', ...set })
    const refused = (text: string) => ({ message: expect.stringContaining(text) })

    test('makes no posted entry void without its reversal', async () => {
        const id = await postedEntry('41')

        await expect(voidWrite(id)).rejects.toMatchObject(
            refused('Journal entry 41 is posted and cannot change (status).')
        )
        expect(await stored(id)).toMatchObject({ status: 'posted' })
    })

    test('makes a posted entry void with its reversal, and changes no other value', async () => {
        const id = await postedEntry('42')
        await reversalFor(id)

        await expect(voidWrite(id, { memo: 'rewritten' })).rejects.toMatchObject(
            refused('Journal entry 42 is posted and cannot change (memo, status).')
        )
        await voidWrite(id)

        expect(await stored(id)).toMatchObject({ status: 'void' })
        await expect(
            server.records.update(ENTRIES, id, { status: 'posted' })
        ).rejects.toMatchObject(refused('Journal entry 42 is void and cannot change.'))
    })

    // The balance of a party holds only if the two entries of a void cancel for each party
    test.each([
        ['customer', 'no', '91', customerRow],
        ['customer', 'another', '92', customerRow],
        ['vendor', 'no', '93', vendorRow],
        ['vendor', 'another', '94', vendorRow],
    ] as const)('takes no reversal of a line of a %s with %s one', async (field, as, number, rowOf) => {
        const party = async () => {
            const row = rowOf(books.main)
            await server.records.create(`books/${field}s`, row)
            return row.id
        }
        const named = await party()
        const other = as === 'another' ? await party() : null
        const { id, lines } = await draft(await signedInAs('keeper'))
        await server.records.update(LINES, lines[0] as string, { [field]: named })
        await stamp(id, 'posted', number)
        await reversalFor(id, {
            lines: mirror =>
                mirror.map(line => (line[field] === named ? { ...line, [field]: other } : line)),
        })

        await expect(voidWrite(id)).rejects.toMatchObject(
            refused(`Journal entry ${number} is posted and cannot change (status).`)
        )
        expect(await stored(id)).toMatchObject({ status: 'posted' })
    })

    const noProof: [name: string, forged: () => Forged][] = [
        ['is a draft', () => ({ status: 'draft' })],
        ['is of another book', () => ({ book: books.second, lines: () => [] })],
        ['has no line', () => ({ lines: () => [] })],
        ['has one line more', () => ({ lines: mirror => [...mirror, mirror[0] as Row] })],
        [
            'has other amounts',
            () => ({
                lines: mirror =>
                    mirror.map(line => ({
                        ...line,
                        debit: Number(line.debit) * 2,
                        credit: Number(line.credit) * 2,
                    })),
            }),
        ],
        [
            'has the sides on other accounts',
            () => ({
                lines: mirror =>
                    mirror.map((line, at) => ({
                        ...line,
                        account: (mirror[1 - at] as Row).account as string,
                    })),
            }),
        ],
    ]

    test.each(noProof)('makes no entry void when the reversal %s', async (_name, forged) => {
        const id = await postedEntry('44')
        await reversalFor(id, forged())

        await expect(voidWrite(id)).rejects.toMatchObject(
            refused('Journal entry 44 is posted and cannot change (status).')
        )
        expect(await stored(id)).toMatchObject({ status: 'posted' })
    })

    test('a void write gives no key a value', async () => {
        const id = await postedEntry('45')
        await reversalFor(id)

        const sets: Row[] = [{ number_key: 999_999 }, { reversal_key: id }, { opening_key: id }]
        for (const set of sets) {
            await expect(voidWrite(id, set)).rejects.toMatchObject(refused('cannot change'))
        }
        expect(await stored(id)).toMatchObject({ status: 'posted' })
    })

    test('a void write takes the keys', async () => {
        const { id } = await draft(await signedInAs('keeper'))
        await server.records.update(ENTRIES, id, { number_key: 48 })
        await stamp(id, 'posted', '48')
        await reversalFor(id)

        await expect(voidWrite(id)).rejects.toMatchObject(refused('cannot change'))
        await voidWrite(id, { number_key: null })
        expect(await stored(id)).toMatchObject({ status: 'void', number_key: null })
    })

    // A new row with this status has no `old` for a check of the change
    test('makes no new entry void without its reversal', async () => {
        const row = entryRow(books.main, { status: 'void', number: '46' })

        await expect(server.records.create(ENTRIES, row)).rejects.toMatchObject(
            refused('cannot change')
        )
        expect(await server.records.get(ENTRIES, row.id)).toBeNull()
    })

    test('the void of a person reads only a reversal of the same book', async () => {
        const id = await postedEntry('47')
        await reversalFor(id, { book: books.second, lines: () => [] })
        const owner = await signedInAs('owner')
        const first = await owner.connection.call('books.voidEntry', { id })

        expect(await owner.connection.call('books.voidEntry', { id })).toEqual(first)
        const { reversal } = first as { reversal: string }
        expect(await stored(reversal)).toMatchObject({ book: books.main })
    })

    test('a draft does not replace itself', async () => {
        const keeper = await signedInAs('keeper')
        const id = newId()

        await expect(draft(keeper, pair, { id, replaces: id })).rejects.toMatchObject(
            rejected(
                'entry_start',
                'The entry this one replaces is a draft. Post it first, or edit the draft itself.'
            )
        )
    })

    test('makes no draft void', async () => {
        const { id } = await draft(await signedInAs('keeper'))
        await reversalFor(id)

        await expect(voidWrite(id)).rejects.toMatchObject(refused('cannot go from draft to void'))
        expect(await stored(id)).toMatchObject({ status: 'draft' })
    })

    test('of a client is refused', async () => {
        const keeper = await signedInAs('keeper')
        const id = await postedEntry('43')
        await reversalFor(id)

        await expect(
            send(keeper, [updateEntry(id, { seen: 1, status: 'void' })])
        ).rejects.toMatchObject(denied)
        expect(await stored(id)).toMatchObject({ status: 'posted' })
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

    // The note of one save is a field with a limit of 98,304 bytes. This is its largest case. A new field of the note
    // fails the list of the names: give it the largest value here and look at the size again
    test('the largest note is below the limit of its field', async () => {
        const keeper = await signedInAs('keeper')
        const most = 1_000_000_000_000_000
        // A line names one party: the longest note has one id before and one after, and a null beside each
        const partyOf = async (collection: 'customers' | 'vendors') => {
            const row = (collection === 'customers' ? customerRow : vendorRow)(books.main)
            return (await server.records.create(`books/${collection}`, row)).id
        }
        const customer = await partyOf('customers')
        const vendor = await partyOf('vendors')
        const { id, lines } = await draft(keeper, entry =>
            many(entry, 50, { debit: most, credit: 0, customer, memo: '\u0001'.repeat(1000) }).map(
                (row, at) => ({ ...row, position: 8_000_000_000_000_000 + at })
            )
        )

        await send(keeper, [
            updateEntry(id, { seen: 1 }),
            ...lines.map((at, n) =>
                updateLine(at, {
                    account: rent,
                    debit: 0,
                    credit: most,
                    position: 9_000_000_000_000_000 + n,
                    customer: null,
                    vendor,
                    memo: '\u0002'.repeat(1000),
                })
            ),
        ])

        const { metadata } = await lastOf(id)
        const note = (metadata as { lines: { lines: (Row & { old: Row })[] } }).lines
        const values = ['account', 'credit', 'customer', 'debit', 'memo', 'position', 'vendor']
        expect(Object.keys(note.lines[0] as Row).sort()).toEqual([...values, 'old', 'op'].sort())
        expect(Object.keys(note.lines[0]?.old as Row).sort()).toEqual(values)
        const bytes = new TextEncoder().encode(JSON.stringify(note)).length
        // Above 64 KiB, and below the 96 KiB of the field
        expect(bytes).toBeGreaterThan(65_536)
        expect(bytes).toBeLessThan(98_304)
    })

    test('has one entry for the delete of a draft with 1,000 lines', async () => {
        const keeper = await signedInAs('keeper')
        const { id } = await draft(keeper, entry => many(entry, 1000))

        await send(keeper, [deleteEntry(id)])

        expect(await linesOf(id)).toEqual([])
        expect((await logOf(id)).map(row => row.verb)).toEqual(['created', 'deleted'])
    })
})

const FIXED_BOOK = rejected('field_fixed', 'This field cannot change.')

describe('what server code writes', () => {
    const linesOfPosted =
        'Journal entry 20 is posted, so its lines cannot change. Void the entry or edit it instead.'

    async function serverDraft() {
        const entry = await server.records.create(ENTRIES, entryRow(books.main))
        const made = await server.records.create(LINES, lineRow(books.main, entry.id, cash))
        return { id: entry.id, line: made.id }
    }

    // A draft with revision 0 and `seen` 0 would take one write with no statement
    test('a draft has revision 1, so a write with no statement is refused', async () => {
        const keeper = await signedInAs('keeper')
        const { id, line: made } = await serverDraft()

        expect(await stored(id)).toMatchObject({ revision: 1 })
        await expect(send(keeper, [updateLine(made, { memo: 'blind' })])).rejects.toMatchObject(
            conflict
        )
        await expect(send(keeper, [updateEntry(id, { memo: 'blind' })])).rejects.toMatchObject(
            conflict
        )
        await send(keeper, [updateEntry(id, { seen: 1, memo: 'seen' })])
        expect(await stored(id)).toMatchObject({ revision: 2, memo: 'seen' })
    })

    test('no write of a line of a posted entry passes', async () => {
        const { id, line: made } = await serverDraft()
        await stamp(id, 'posted', '20')
        const before = await linesOf(id)
        // The record API of the test server gives the text only
        const refusal = { message: expect.stringContaining(linesOfPosted) }

        await expect(
            server.records.create(LINES, lineRow(books.main, id, cash))
        ).rejects.toMatchObject(refusal)
        await expect(server.records.update(LINES, made, { memo: 'x' })).rejects.toMatchObject(
            refusal
        )
        await expect(server.records.delete(LINES, made)).rejects.toMatchObject(refusal)
        expect(await linesOf(id)).toEqual(before)
    })

    // A write of a record would leave the sums of the account as they are. Only a function that owns the change of the
    // sums changes a posted or a void entry
    test.each(['posted', 'void'] as const)('no record write changes a %s entry', async status => {
        const { id, line: made } = await serverDraft()
        await stamp(id, status, status === 'posted' ? '22' : '23')
        const before = [await stored(id), await linesOf(id)]
        const name = `Journal entry ${status === 'posted' ? '22' : '23'} is ${status}`
        const refusal = { message: expect.stringContaining(name) }

        await expect(server.records.update(ENTRIES, id, { memo: 'x' })).rejects.toMatchObject(
            refusal
        )
        await expect(server.records.update(ENTRIES, id, { status: 'draft' })).rejects.toMatchObject(
            refusal
        )
        await expect(server.records.delete(ENTRIES, id)).rejects.toMatchObject(refusal)
        expect([await stored(id), await linesOf(id)]).toEqual(before)
        expect(await line(made)).toMatchObject({ entry: id })
    })

    test('server code deletes a draft and its lines', async () => {
        const { id } = await serverDraft()
        await server.records.delete(ENTRIES, id)
        expect(await linesOf(id)).toEqual([])
    })

    // The seed does these writes in the server
    test('a write of a posted entry by server code is refused, also through tx.as(user)', async () => {
        const owner = await signedInAs('owner')
        const found = (await rows(owner, 'books/settings')).find(row => row.book === books.second)

        expect(JSON.parse(String(found?.default_customer_message))).toEqual({
            own: 'line_fixed',
            posted: 'line_fixed',
            again: 'entry_fixed',
            draft: 'written',
            stamped: 'entry_fixed',
            remade: 'entry_fixed',
        })
    })
})

// The server sees the delete and the new insert of one id as one change of that row
describe('a row that one write deletes and makes again', () => {
    test('a draft does not move to another book', async () => {
        const owner = await signedInAs('owner')
        const { id } = await draft(owner)

        await expect(
            send(owner, [deleteEntry(id), insertEntry(clientEntry({ id, book: books.second }))])
        ).rejects.toMatchObject(FIXED_BOOK)
        expect(await stored(id)).toMatchObject({ book: books.main })
    })

    test('a line does not leave a posted entry', async () => {
        const owner = await signedInAs('owner')
        const posted = await draft(owner)
        const other = await draft(owner)
        await stamp(posted.id, 'posted', '21')
        const id = posted.lines[0] as string
        const before = await line(id)

        await expect(
            send(owner, [
                updateEntry(other.id, { seen: 1 }),
                deleteLine(id),
                insertLine(clientLine(other.id, { id })),
            ])
        ).rejects.toMatchObject(
            rejected('line_fixed', 'A line cannot move to another journal entry.')
        )
        expect(await line(id)).toEqual(before)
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
        const { user, level, can_write, is_admin, is_books_admin, source } = old
        const values = { user, book, level, can_write, is_admin, is_books_admin, source }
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
            [insertLine(lineRow(book, made.id, cash))],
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
