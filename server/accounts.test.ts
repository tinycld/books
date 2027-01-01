// The chart of accounts: the checks of each write of `server/ledger/accounts.ts`, the live check, the copy of a chart to
// a new book, the import, and the accounts that Books makes itself

import { connect, newId, type Row } from '@ferrobase/client'
import {
    type Client,
    denied,
    insert,
    remove,
    rows,
    startCoreServer,
    type TestServer,
    untilPasses,
    update,
} from '@tinycld/core/server-test-helpers'
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest'
import {
    ACCOUNT_CYCLE,
    ACCOUNT_NAME_REQUIRED,
    ACCOUNT_NAME_TAKEN,
    ACCOUNT_NUMBER_TAKEN,
    ACCOUNT_PARENT_ACTIVE_FIRST,
    ACCOUNT_PARENT_INACTIVE,
    ACCOUNT_PARENT_MISSING,
    accountDeleteLinesMessage,
    accountDepthMessage,
    accountDetailTypeMessage,
    accountParentTypeMessage,
    accountSubAccountsMessage,
    BOX_NEEDS_EXPENSE_TYPE,
    inactiveRefusalMessage,
    NEEDS_RETAINED_EARNINGS,
    SECOND_RETAINED_EARNINGS,
    typeLockMessage,
} from '../shared/account-messages'
import { emailOf, OWNER, type PersonName, TEST_ENV } from './test-books'
import { ACCOUNTS_ENV } from './test-ensure'
import { accountRow, entryRow, lineRow } from './test-ledger'

const ACCOUNTS = 'books/accounts'
const ENTRIES = 'books/journal_entries'
const LINES = 'books/journal_lines'
const ACCESS = 'books/book_access'

const refused = (reason: string, message?: string, field?: string) => ({
    code: 'rejected',
    reason,
    ...(message && { message }),
    ...(field && { field }),
})

let server: TestServer
const clients = new Map<string, Client>()
const books: Record<string, string> = {}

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

/** A book with no account. */
async function freshBook(copyFrom?: string, id = newId()) {
    const slug = `a-${id.slice(-12).toLowerCase()}`
    const args = { id, name: 'Chart', slug, defaultLevel: 'none' as const }
    const copy = copyFrom ? { copyFrom, copyKinds: ['accounts' as const] } : {}
    await (await owner()).connection.call('books.createBook', { ...args, ...copy })
    return id
}

/** A row as a client sends it: an expense account with a name of its own. */
function account(book: string, set: Row = {}) {
    const id = newId()
    return { id, book, name: `A ${id}`, type: 'expense', detail_type: 'utilities', ...set }
}

const add = async (book: string, set: Row = {}) => {
    const row = account(book, set)
    await insert(await owner(), ACCOUNTS, row)
    return row.id
}
const change = async (id: string, set: Row) => update(await owner(), ACCOUNTS, id, set)
const drop = async (id: string) => remove(await owner(), ACCOUNTS, id)
const stored = async (id: string) => (await server.records.get(ACCOUNTS, id)) as Row | null
const fullName = async (id: string) => (await stored(id))?.full_name

/** One write of several changes. */
async function inOneWrite(changes: [id: string, set: Row][]) {
    const { connection } = await owner()
    return connection.write(
        changes.map(([id, set]) => ({ op: 'update', collection: ACCOUNTS, id, set })),
        { jsonFields: new Set(changes.flatMap(([, set]) => Object.keys(set))) }
    )
}

/** An entry with one line on the account, written with full authority. */
async function use(book: string, account: string) {
    const entry = await server.records.create(ENTRIES, entryRow(book))
    await server.records.create(LINES, lineRow(book, entry.id, account))
}

const ofBook = async (book: string) =>
    (await rows(await owner(), ACCOUNTS)).filter(row => row.book === book)

const logOf = async (resource: string) =>
    (await rows(await owner(), 'core/audit_logs')).filter(row => row.resource_id === resource)

beforeAll(async () => {
    server = await startCoreServer(TEST_ENV)
    for (const book of await rows(await owner(), 'books/books')) {
        books[String(book.slug)] = book.id as string
    }
})

afterAll(async () => {
    for (const { connection } of clients.values()) connection.close()
    await server?.stop()
})

describe('the name, the number and the type', () => {
    let book = ''
    beforeAll(async () => {
        book = await freshBook()
    })

    test('a new account gets the currency of the book, its path and no number', async () => {
        const id = await add(book, { name: 'Utilities', number: '' })
        expect(await stored(id)).toMatchObject({
            currency: 'USD',
            full_name: 'Utilities',
            name_key: ':utilities',
            number: null,
        })
        await add(book, { number: '' })
    })

    test('one name is once below one parent, and one number once in a book', async () => {
        const rent = await add(book, { name: 'Rent', number: '6000' })
        const name = refused('account_name', ACCOUNT_NAME_TAKEN, 'name')
        const number = refused('account_number', ACCOUNT_NUMBER_TAKEN, 'number')
        await expect(add(book, { name: 'RENT' })).rejects.toMatchObject(name)
        await expect(add(book, { number: '6000' })).rejects.toMatchObject(number)
        const other = await add(book, { name: 'Power' })
        await expect(change(other, { name: 'rent' })).rejects.toMatchObject(name)
        await expect(change(other, { number: '6000' })).rejects.toMatchObject(number)
        const child = await add(book, { name: 'Rent', parent: rent })
        await expect(change(child, { parent: null })).rejects.toMatchObject(name)
        await change(rent, { name: 'RENT' })
        await add(await freshBook(), { name: 'Rent', number: '6000' })
    })

    test('an account has a name, also in the import', async () => {
        const blank = refused('account_name', ACCOUNT_NAME_REQUIRED, 'name')
        const id = await add(book)
        // The last two are a zero width space and a Hangul filler, which nobody sees
        for (const name of ['', '   ', '\u200B', '\u3164']) {
            await expect(add(book, { name })).rejects.toMatchObject(blank)
            await expect(change(id, { name })).rejects.toMatchObject(blank)
        }
        const line = { id: newId(), name: ' ', type: 'expense', detail_type: 'utilities' }
        const { connection } = await owner()
        expect(await connection.call('books.importAccounts', { book, rows: [line] })).toEqual({
            created: 0,
            problems: [{ row: 0, field: 'name', message: ACCOUNT_NAME_REQUIRED }],
        })
    })

    test('a detail type belongs to its type', async () => {
        await expect(add(book, { type: 'bank', detail_type: 'rent_lease' })).rejects.toMatchObject(
            refused(
                'account_detail_type',
                accountDetailTypeMessage('rent_lease', 'Bank'),
                'detail_type'
            )
        )
    })

    test('a number has no space, and a name at most 200 characters', async () => {
        await expect(add(book, { number: '60 00' })).rejects.toMatchObject(
            refused('field_limit', undefined, 'number')
        )
        await expect(add(book, { name: 'n'.repeat(201) })).rejects.toMatchObject(
            refused('field_limit', 'Use at most 200 characters.', 'name')
        )
    })

    test('an account stays in its book', async () => {
        const id = await add(book)
        await expect(change(id, { book: books.main })).rejects.toMatchObject(
            refused('field_fixed', undefined, 'book')
        )
    })
})

describe('the parent, the loop and the depth', () => {
    let book = ''
    beforeAll(async () => {
        book = await freshBook()
    })

    test('a sub-account has the type of its parent', async () => {
        const parent = await add(book)
        const other = { type: 'other_asset', detail_type: 'security_deposits', parent }
        await expect(add(book, other)).rejects.toMatchObject(
            refused('account_parent', accountParentTypeMessage('Expense'), 'parent')
        )
    })

    test('the parent is an account of the same book', async () => {
        const away = await add(await freshBook())
        for (const parent of [away, newId()]) {
            await expect(add(book, { parent })).rejects.toMatchObject(
                refused('account_parent', ACCOUNT_PARENT_MISSING, 'parent')
            )
        }
    })

    test('an account is not below itself', async () => {
        const a = await add(book)
        const b = await add(book, { parent: a })
        for (const parent of [b, a]) {
            await expect(change(a, { parent })).rejects.toMatchObject(
                refused('account_parent', ACCOUNT_CYCLE, 'parent')
            )
        }
    })

    test('two moves in one write make no loop', async () => {
        const a = await add(book)
        const b = await add(book)
        await expect(
            inOneWrite([
                [a, { parent: b }],
                [b, { parent: a }],
            ])
        ).rejects.toMatchObject(refused('account_parent', ACCOUNT_CYCLE))
        expect((await stored(a))?.parent).toBeNull()
        expect((await stored(b))?.parent).toBeNull()
    })

    test('the chart has at most 5 levels, also with the accounts that move', async () => {
        const levels = [await add(book)]
        for (let level = 2; level <= 5; level += 1) {
            levels.push(await add(book, { parent: String(levels.at(-1)) }))
        }
        const deeper = refused('account_parent', accountDepthMessage(5), 'parent')
        await expect(add(book, { parent: levels[4] })).rejects.toMatchObject(deeper)
        const top = await add(book)
        await add(book, { parent: top })
        await expect(change(top, { parent: levels[3] })).rejects.toMatchObject(deeper)
        await change(top, { parent: levels[2] })
    })
})

describe('the paths', () => {
    let book = ''
    beforeAll(async () => {
        book = await freshBook()
    })

    test('a path follows a rename and a move, also below', async () => {
        const top = await add(book, { name: 'Software' })
        const child = await add(book, { name: 'Design Tools', parent: top })
        const grandchild = await add(book, { name: 'Figma', parent: child })
        const office = await add(book, { name: 'Office' })
        expect(await fullName(grandchild)).toBe('Software:Design Tools:Figma')

        await change(top, { name: 'Subscriptions' })
        expect(await fullName(grandchild)).toBe('Subscriptions:Design Tools:Figma')

        await change(child, { parent: office })
        expect(await fullName(child)).toBe('Office:Design Tools')
        expect(await fullName(grandchild)).toBe('Office:Design Tools:Figma')
        expect((await stored(child))?.name_key).toBe(`${office}:design tools`)

        await change(office, { description: 'Monthly tools' })
        expect(await fullName(grandchild)).toBe('Office:Design Tools:Figma')
    })

    test('a parent and its sub-account renamed in one write get the right paths', async () => {
        const top = await add(book, { name: 'Travel' })
        const child = await add(book, { name: 'Air', parent: top })
        const low = await add(book, { name: 'Fees', parent: child })
        await inOneWrite([
            [child, { name: 'Flights' }],
            [top, { name: 'Trips' }],
        ])
        expect(await fullName(child)).toBe('Trips:Flights')
        expect(await fullName(low)).toBe('Trips:Flights:Fees')
    })

    test('a rename above 300 accounts gives each of them its path, and one log entry', async () => {
        // A bank account, as the rows of `accountRow` below it are
        const top = await add(book, { name: 'Big', type: 'bank', detail_type: 'checking' })
        const below: string[] = []
        for (let n = 0; n < 300; n += 1) {
            const parent = n < 10 ? top : below[n % 10]
            const row = accountRow(book, { name: `Sub ${n}`, parent })
            await server.records.create(ACCOUNTS, row)
            below.push(row.id)
        }
        const seen = new Map<string, unknown>()
        const admin = await owner()
        const set = (row: Row) => seen.set(String(row.id), row.full_name)
        const end = admin.connection.subscribe(
            ACCOUNTS,
            { where: null },
            {
                onSnapshot: all => all.forEach(set),
                onDelta: changed => changed.forEach(set),
                onInsert: set,
                onUpdate: set,
                onDelete() {},
                onError() {},
            }
        )
        await change(top, { name: 'Large' })
        // The paths are set with raw SQL, which also reaches a subscriber
        await untilPasses(() => expect(seen.get(below[299] as string)).toBe('Large:Sub 9:Sub 299'))
        end()
        const names = (await ofBook(book)).map(row => String(row.full_name))
        expect(names.filter(name => name.startsWith('Large:'))).toHaveLength(300)
        expect((await logOf(top)).map(row => row.verb).sort()).toEqual(['created', 'updated'])
        // The one entry of the create by the test has no user, so it is not in the log
        expect(await logOf(below[299] as string)).toEqual([])
    })
})

describe('what an account in use keeps', () => {
    let book = ''
    beforeAll(async () => {
        book = await freshBook()
    })

    test('the type, while lines are on it', async () => {
        const rent = await add(book, { detail_type: 'rent_lease' })
        await use(book, rent)
        const other = { type: 'other_expense', detail_type: 'other_misc_expense' }
        await expect(change(rent, other)).rejects.toMatchObject(
            refused('account_type', String(typeLockMessage({ lines: 1, children: 0 })), 'type')
        )
    })

    test('the type, while it has sub-accounts', async () => {
        const top = await add(book)
        await add(book, { parent: top })
        const other = { type: 'other_expense', detail_type: 'depreciation' }
        await expect(change(top, other)).rejects.toMatchObject(
            refused('account_type', String(typeLockMessage({ lines: 0, children: 1 })), 'type')
        )
    })

    test('the row, while lines or sub-accounts are on it', async () => {
        const rent = await add(book)
        await use(book, rent)
        await expect(drop(rent)).rejects.toMatchObject(
            refused('account_in_use', accountDeleteLinesMessage(1))
        )
        const top = await add(book)
        await add(book, { parent: top })
        await expect(drop(top)).rejects.toMatchObject(
            refused('account_in_use', accountSubAccountsMessage(1))
        )
        const unused = await add(book)
        await drop(unused)
        expect(await stored(unused)).toBeNull()
    })
})

describe('inactive accounts', () => {
    let book = ''
    beforeAll(async () => {
        book = await freshBook()
    })

    async function inactiveParent() {
        const id = await add(book)
        await change(id, { inactive: true })
        return id
    }

    test('an account with active sub-accounts stays active', async () => {
        const top = await add(book)
        await add(book, { parent: top })
        await expect(change(top, { inactive: true })).rejects.toMatchObject(
            refused('account_inactive', inactiveRefusalMessage(1), 'inactive')
        )
    })

    test('an active account is not made or moved below an inactive parent', async () => {
        const parent = await inactiveParent()
        const no = refused('account_inactive', ACCOUNT_PARENT_INACTIVE, 'parent')
        await expect(add(book, { parent })).rejects.toMatchObject(no)
        await add(book, { parent, inactive: true })
        const free = await add(book)
        await expect(change(free, { parent })).rejects.toMatchObject(no)
        expect((await stored(free))?.parent).toBeNull()
    })

    test('Make active needs an active parent', async () => {
        const parent = await add(book)
        const child = await add(book, { parent })
        await change(child, { inactive: true })
        await change(parent, { inactive: true })
        await expect(change(child, { inactive: false })).rejects.toMatchObject(
            refused('account_inactive', ACCOUNT_PARENT_ACTIVE_FIRST, 'inactive')
        )
        await change(parent, { inactive: false })
        await change(child, { inactive: false })
    })

    test('one write does not go around it', async () => {
        const parent = await add(book)
        const child = await add(book, { parent })
        await expect(
            inOneWrite([
                [child, { inactive: true }],
                [parent, { inactive: true }],
                [child, { inactive: false }],
            ])
        ).rejects.toMatchObject(refused('account_inactive', ACCOUNT_PARENT_ACTIVE_FIRST))
        expect((await stored(child))?.inactive).toBe(false)
        expect((await stored(parent))?.inactive).toBe(false)
    })
})

describe('the 1099 box', () => {
    let book = ''
    beforeAll(async () => {
        book = await freshBook()
    })
    const noBox = refused('account_form_1099_box', BOX_NEEDS_EXPENSE_TYPE, 'form_1099_box')

    test.each([
        ['bank', 'checking', 'nec_1'],
        ['income', 'service_income', 'misc_1'],
    ])('is not on a %s account', async (type, detail_type, form_1099_box) => {
        await expect(add(book, { type, detail_type, form_1099_box })).rejects.toMatchObject(noBox)
    })

    test.each([
        ['cost_of_goods_sold', 'supplies_materials', 'nec_1'],
        ['expense', 'advertising_marketing', 'misc_1'],
        ['other_expense', 'depreciation', 'misc_10'],
    ])('is on a %s account', async (type, detail_type, form_1099_box) => {
        const id = await add(book, { type, detail_type, form_1099_box })
        expect((await stored(id))?.form_1099_box).toBe(form_1099_box)
    })

    test('keeps the type in the expense group', async () => {
        const income = await add(book, { type: 'income', detail_type: 'service_income' })
        await expect(change(income, { form_1099_box: 'misc_1' })).rejects.toMatchObject(noBox)
        const mapped = await add(book, { form_1099_box: 'misc_10' })
        const toIncome = { type: 'income', detail_type: 'service_income' }
        await expect(change(mapped, toIncome)).rejects.toMatchObject(noBox)
        await change(mapped, { type: 'other_expense', detail_type: 'depreciation' })
        await change(mapped, { ...toIncome, form_1099_box: null })
        expect(await stored(mapped)).toMatchObject({ type: 'income', form_1099_box: null })
    })

    test('stays on an inactive account, and goes with its account', async () => {
        const id = await add(book, { form_1099_box: 'misc_1' })
        await change(id, { inactive: true })
        expect((await stored(id))?.form_1099_box).toBe('misc_1')
        await drop(id)
        expect(await stored(id)).toBeNull()
    })

    test('is one of each account, and several accounts share a box', async () => {
        const parent = await add(book, { form_1099_box: 'nec_1' })
        await add(book, { form_1099_box: 'nec_1' })
        const child = await add(book, { parent })
        expect((await stored(child))?.form_1099_box).toBeNull()
        await expect(add(book, { form_1099_box: 'misc_7' })).rejects.toMatchObject({
            code: 'invalid_row',
        })
    })
})

describe('Retained earnings', () => {
    const RETAINED = { type: 'equity', detail_type: 'retained_earnings' }

    async function withRetained() {
        const book = await freshBook()
        return { book, id: await add(book, { ...RETAINED, number: '3900' }) }
    }

    test('a chart has at most one', async () => {
        const { book } = await withRetained()
        const no = refused('account_detail_type', SECOND_RETAINED_EARNINGS, 'detail_type')
        await expect(add(book, RETAINED)).rejects.toMatchObject(no)
        const owners = await add(book, { type: 'equity', detail_type: 'owners_equity' })
        await expect(change(owners, { detail_type: 'retained_earnings' })).rejects.toMatchObject(no)
    })

    test('is not made inactive', async () => {
        await expect(add(await freshBook(), { ...RETAINED, inactive: true })).rejects.toMatchObject(
            refused('account_detail_type', NEEDS_RETAINED_EARNINGS)
        )
    })

    test('the only one stays as it is, and takes a new name and number', async () => {
        const { id } = await withRetained()
        const no = refused('account_detail_type', NEEDS_RETAINED_EARNINGS)
        await expect(drop(id)).rejects.toMatchObject(no)
        const changes: Row[] = [
            { inactive: true },
            { detail_type: 'owners_equity' },
            { type: 'long_term_liability', detail_type: 'notes_payable' },
        ]
        for (const set of changes) {
            await expect(change(id, set)).rejects.toMatchObject(no)
        }
        expect(await stored(id)).toMatchObject({ ...RETAINED, inactive: false })
        await change(id, { name: 'Accumulated earnings', number: '3950' })
    })
})

describe('the rule and the live check of a write', () => {
    const accessOf = async (user: string, book: string) =>
        String(
            (await rows(await owner(), ACCESS)).find(row => row.user === user && row.book === book)
                ?.id
        )

    const writes = (client: Client, there: string, book: string) => [
        () => insert(client, ACCOUNTS, account(book)),
        () => update(client, ACCOUNTS, there, { description: 'changed' }),
        () => remove(client, ACCOUNTS, there),
    ]

    test('a bookkeeper writes an account, and the log names the writer', async () => {
        const keeper = await person('keeper')
        const row = account(books.main as string)
        await insert(keeper, ACCOUNTS, row)
        await update(keeper, ACCOUNTS, row.id, { description: 'Power' })
        await remove(keeper, ACCOUNTS, row.id)
        const log = await logOf(row.id)
        expect(log.map(entry => entry.verb).sort()).toEqual(['created', 'deleted', 'updated'])
        expect(log.every(entry => entry.actor === keeper.id)).toBe(true)
        // The history of a record finds its book here
        const book = { book: books.main }
        expect(log.map(entry => entry.metadata)).toEqual([book, book, book])
    })

    // `mayWrite` alone: the live rows give the right, and the row of `book_access` does not
    test('the rule asks for the right to write in the row of the access', async () => {
        const keeper = await person('keeper')
        const there = await add(books.main as string)
        const row = await accessOf(keeper.id, books.main as string)
        await server.records.update(ACCESS, row, { can_write: false })
        for (const write of writes(keeper, there, books.main as string)) {
            await expect(write()).rejects.toMatchObject(denied)
        }
        await server.records.update(ACCESS, row, { can_write: true })
        await update(keeper, ACCOUNTS, there, { description: 'changed' })
    })

    // The live check alone: the row of `book_access` gives a right that the live rows do not give (G135)
    test('a person who lost the right writes no account before the rows follow', async () => {
        const reader = await person('reader')
        const there = await add(books.main as string)
        const row = await accessOf(reader.id, books.main as string)
        await server.records.update(ACCESS, row, { can_write: true })
        for (const write of writes(reader, there, books.main as string)) {
            await expect(write()).rejects.toMatchObject(refused('book_read_only'))
        }
        expect((await stored(there))?.description).toBeNull()
        await server.records.update(ACCESS, row, { can_write: false })
    })
})

describe('the copy of a chart', () => {
    /** A book with `size` accounts: 10 top accounts, 40 below them, and the others below these. */
    async function chartOf(size: number) {
        const book = await freshBook()
        const ids: string[] = []
        for (let n = 0; n < size; n += 1) {
            const parent = n < 10 ? undefined : ids[n < 50 ? n % 10 : 10 + (n % 40)]
            const set = { name: `Account ${n}`, number: n % 2 === 0 ? `${1000 + n}` : '' }
            const row = accountRow(book, parent ? { ...set, parent } : set)
            await server.records.create(ACCOUNTS, row)
            ids.push(row.id)
        }
        return book
    }

    const shape = (found: Row[]) => {
        const names = new Map(found.map(row => [row.id, row.full_name]))
        return found
            .map(({ id, book, parent, name_key, ...row }): Row => {
                const above = names.get(parent as string) ?? null
                const key = String(name_key).slice(String(name_key).indexOf(':'))
                return { ...row, above, key }
            })
            .sort((a, b) => String(a.full_name).localeCompare(String(b.full_name)))
    }

    test.each([300, 1_000])('a new book takes %i accounts, with one log entry', async size => {
        const from = await chartOf(size)
        const id = newId()
        const admin = await owner()
        const arrived = new Set<string>()
        const end = admin.connection.subscribe(
            ACCOUNTS,
            { where: null },
            {
                onSnapshot() {},
                onDelta: changed => {
                    for (const row of changed) arrived.add(String(row.id))
                },
                onInsert: row => arrived.add(String(row.id)),
                onUpdate() {},
                onDelete() {},
                onError() {},
            }
        )
        await freshBook(from, id)
        const made = await ofBook(id)
        const source = await ofBook(from)
        expect(made).toHaveLength(size)
        expect(shape(made)).toEqual(shape(source))
        const sources = new Set(source.map(row => row.id))
        expect(made.filter(row => sources.has(row.id as string))).toEqual([])
        // The ids come from SQL: a subscriber gets the rows, and the server takes a write of one
        await untilPasses(() =>
            expect(made.filter(row => !arrived.has(String(row.id)))).toEqual([])
        )
        end()
        const low = made.find(row => String(row.full_name).split(':').length === 3) as Row
        expect(low.name_key).toBe(`${low.parent}:${String(low.name).toLowerCase()}`)
        await change(String(low.id), { description: 'copied' })
        await expect(
            add(id, {
                parent: low.parent,
                name: String(low.name),
                type: 'bank',
                detail_type: 'checking',
            })
        ).rejects.toMatchObject(refused('account_name', ACCOUNT_NAME_TAKEN, 'name'))
        const entries = (await logOf(id)).filter(entry => entry.verb === 'books.rows_copied')
        expect(entries).toEqual([
            expect.objectContaining({
                actor: admin.id,
                resource_type: 'books/books',
                metadata: { book: id, from, accounts: size },
            }),
        ])
        expect(await logOf(String(low.id))).toHaveLength(1)
        // A second call of the same book copies nothing more
        await freshBook(from, id)
        expect(await ofBook(id)).toHaveLength(size)
    })

    test('a new book with no kind to copy has no account', async () => {
        const from = await freshBook()
        await add(from)
        const id = newId()
        const slug = `a-${id.slice(-12).toLowerCase()}`
        await (await owner()).connection.call('books.createBook', {
            id,
            name: 'Empty',
            slug,
            defaultLevel: 'none',
            copyFrom: from,
        })
        expect(await ofBook(id)).toEqual([])
    })
})

describe('the import', () => {
    const line = (set: Row = {}) => {
        const id = newId()
        return { id, name: `Imported ${id}`, type: 'expense', detail_type: 'utilities', ...set }
    }
    type Line = ReturnType<typeof line>
    const importInto = async (book: string, lines: Line[], name?: PersonName) => {
        const client = name ? await person(name) : await owner()
        return client.connection.call('books.importAccounts', { book, rows: lines })
    }

    test('makes 200 accounts in one write, each parent before its sub-accounts', async () => {
        const book = await freshBook()
        const tops = Array.from({ length: 20 }, (_, n) => line({ number: `${6000 + n}` }))
        const subs = Array.from({ length: 180 }, (_, n) => line({ parent: tops[n % 20]?.id }))
        // The file names a sub-account before its parent
        expect(await importInto(book, [...subs, ...tops])).toEqual({ created: 200, problems: [] })
        expect(await ofBook(book)).toHaveLength(200)
        expect(await fullName(String(subs[0]?.id))).toBe(`${tops[0]?.name}:${subs[0]?.name}`)
        expect(await logOf(String(subs[0]?.id))).toHaveLength(1)
    })

    test('saves no row when one row is refused, and names each refused row', async () => {
        const book = await freshBook()
        await add(book, { name: 'Taken', number: '7000' })
        const bad = line({ detail_type: 'rent_lease', type: 'bank' })
        const lines = [
            line(),
            bad,
            line({ parent: bad.id, type: 'bank', detail_type: 'checking' }),
            line({ name: 'taken' }),
            line({ number: '7000' }),
            line({ type: 'nothing' }),
            line({ name: 'n'.repeat(201) }),
        ]
        const answer = await importInto(book, lines)
        expect(answer).toEqual({
            created: 0,
            problems: [
                {
                    row: 1,
                    field: 'detail_type',
                    message: accountDetailTypeMessage('rent_lease', 'Bank'),
                },
                { row: 2, field: 'parent', message: 'The parent row has an error.' },
                { row: 3, field: 'name', message: ACCOUNT_NAME_TAKEN },
                { row: 4, field: 'number', message: ACCOUNT_NUMBER_TAKEN },
                { row: 5, field: 'type', message: 'nothing is not an account type.' },
                { row: 6, field: 'name', message: 'Use at most 200 characters.' },
            ],
        })
        expect(await ofBook(book)).toHaveLength(1)
    })

    test('takes 200 rows and no more', async () => {
        const lines = Array.from({ length: 201 }, () => line())
        await expect(importInto(await freshBook(), lines)).rejects.toMatchObject(
            refused('bad_arguments')
        )
    })

    test('is refused to a reader, with no row', async () => {
        const before = (await ofBook(books.main as string)).length
        await expect(importInto(books.main as string, [line()], 'reader')).rejects.toMatchObject(
            refused('book_read_only')
        )
        expect(await ofBook(books.main as string)).toHaveLength(before)
    })

    test('a bookkeeper imports, and the log names the writer and the book', async () => {
        const book = books.main as string
        const row = line()
        const answer = await importInto(book, [row], 'keeper')
        expect(answer).toEqual({ created: 1, problems: [] })
        const keeper = (await person('keeper')).id
        expect(await logOf(row.id)).toEqual([
            expect.objectContaining({ actor: keeper, verb: 'created' }),
        ])
        const entries = (await logOf(book)).filter(
            entry => entry.verb === 'books.accounts_imported'
        )
        expect(entries.at(-1)).toMatchObject({
            actor: keeper,
            resource_type: 'books/books',
            metadata: { book, accounts: 1 },
        })
    })

    test('answers a second call of the same rows as the first one', async () => {
        const book = await freshBook()
        const parent = line({ number: '6000' })
        const lines = [parent, line({ parent: parent.id })]
        const first = await importInto(book, lines)
        expect(await importInto(book, lines)).toEqual(first)
        expect(await ofBook(book)).toHaveLength(2)
        const done = (await logOf(book)).filter(entry => entry.verb === 'books.accounts_imported')
        expect(done).toHaveLength(1)
        // Some of the ids are saved: these are not the rows of the first call
        await expect(importInto(book, [parent, line()])).rejects.toMatchObject(
            refused('bad_arguments')
        )
        expect(await ofBook(book)).toHaveLength(2)
    })

    test('takes the id of a row only when it is an id', async () => {
        const book = await freshBook()
        const row = line({ id: 'not-an-id' })
        await expect(importInto(book, [row])).rejects.toMatchObject(refused('bad_arguments'))
        const twice = line()
        await expect(importInto(book, [twice, twice])).rejects.toMatchObject(
            refused('bad_arguments')
        )
    })

    // The answer has no word on where the id is: the caller can have no right to read that book
    test('refuses an id that a row of another book has, with no detail', async () => {
        const used = await add(await freshBook())
        const book = await freshBook()
        await expect(importInto(book, [line(), line({ id: used })])).rejects.toMatchObject(
            refused('bad_arguments', 'These accounts cannot be imported.')
        )
        expect(await ofBook(book)).toEqual([])
    })

    // The live check alone, as for a client write: the row of `book_access` is not asked
    test('is refused to a person who lost the right before the rows follow', async () => {
        const reader = await person('reader')
        const row = String(
            (await rows(await owner(), ACCESS)).find(
                found => found.user === reader.id && found.book === books.main
            )?.id
        )
        await server.records.update(ACCESS, row, { can_write: true })
        await expect(importInto(books.main as string, [line()], 'reader')).rejects.toMatchObject(
            refused('book_read_only')
        )
        await server.records.update(ACCESS, row, { can_write: false })
    })

    test('writes no account to an archived book', async () => {
        const book = await freshBook()
        await update(await owner(), 'books/books', book, { archived: true })
        await expect(importInto(book, [line()])).rejects.toMatchObject(refused('book_read_only'))
        expect(await ofBook(book)).toEqual([])
    })
})

// The seed of this environment calls `ensureAccount` in the server: no function calls it before the post
describe('the accounts that Books makes', () => {
    let seeded: TestServer
    let admin: Client
    let made: Row[]
    let payable = ''

    beforeAll(async () => {
        seeded = await startCoreServer(ACCOUNTS_ENV)
        const { id, token } = await seeded.signInAs(OWNER)
        const url = `${seeded.url.replace(/^http/, 'ws')}/ws`
        const connection = connect({ url, auth: () => token })
        admin = { id, connection }
        await vi.waitFor(() => expect(connection.status()).toBe('open'), { timeout: 5_000 })
        const third = (await rows(admin, 'books/books')).find(row => row.slug === 'third')?.id
        made = (await rows(admin, ACCOUNTS)).filter(row => row.book === third)
        const settings = (await rows(admin, 'books/settings')).find(row => row.book === third)
        payable = String(settings?.address)
    })

    afterAll(async () => {
        admin?.connection.close()
        await seeded?.stop()
    })

    const named = (name: string) => made.find(row => row.name === name)

    test('makes one account of each kind, also when it is asked two times', () => {
        expect(made.map(row => [row.name, row.number, row.type, row.detail_type]).sort()).toEqual([
            ['Accounts payable', '2000', 'accounts_payable', 'accounts_payable'],
            ['Accounts receivable 2', null, 'accounts_receivable', 'accounts_receivable'],
            ['Accounts receivable', '1100', 'accounts_receivable', 'accounts_receivable'],
            ['Cost of goods sold', '5000', 'cost_of_goods_sold', 'supplies_materials'],
            ['Inventory asset', '1300', 'other_current_asset', 'inventory'],
            ['Inventory shrinkage', '5100', 'cost_of_goods_sold', 'inventory_shrinkage'],
            ['Opening Balance Equity', '3000', 'equity', 'opening_balance_equity'],
            ['Payable, no number', null, 'accounts_payable', 'accounts_payable'],
            ['Retained earnings', '3500', 'equity', 'retained_earnings'],
            ['Undeposited funds', '1200', 'other_current_asset', 'undeposited_funds'],
        ])
        expect(named('Retained earnings')).toMatchObject({
            currency: 'USD',
            full_name: 'Retained earnings',
        })
    })

    // An inactive account keeps its name and number, so the new one steps past both
    test('takes the first active account in chart order', () => {
        expect(named('Accounts receivable')?.inactive).toBe(true)
        expect(payable).toBe(named('Accounts payable')?.id)
    })
})
