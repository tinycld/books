// Each function of books reads the live rows of the caller in its own transaction

import { newId, type Row } from '@ferrobase/client'
import { type Client, insert, rows, testClients, update } from '@tinycld/core/server-test-helpers'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { type Draft, ENTRIES, type Ledger, type LineOf, startLedger } from '../tests/ledger-world'
import { staleAccess } from '../tests/stale-access'
import type * as functions from './rpc'

let ledger: Ledger
let clients: ReturnType<typeof testClients>
let lines: LineOf[] = []

beforeAll(async () => {
    ledger = await startLedger()
    clients = testClients(ledger.server)
    lines = [
        [await ledger.account('bank'), 100, 0],
        [await ledger.account('bank'), 0, 100],
    ]
})

afterAll(async () => {
    clients?.close()
    await ledger?.stop()
})

const noAccess = {
    code: 'rejected',
    reason: 'book_no_access',
    message: 'You do not have access to this book.',
}
const readOnly = {
    code: 'rejected',
    reason: 'book_read_only',
    message: 'Your access to this book is read-only.',
}

const notAdmin = {
    code: 'rejected',
    reason: 'rebuild_admin',
    message: 'Only a Books admin can rebuild balances.',
}

const call = (by: Client, name: string, args: unknown) => by.connection.call(name, args as null)

interface Case {
    refusal: object
    /** A person for whom the call passes */
    allowed: 'books' | 'manager' | 'reader'
    /** It writes nothing: each person who reads the book may call it */
    reads?: true
    /** The call takes a posted entry, so the control posts its draft first */
    onPosted?: true
    /** `book` is the book that `deleteBook` deletes */
    run(by: Client, draft: Draft, book: string): Promise<unknown>
}

const newBook = (by: Client, id = newId()) =>
    call(by, 'books.createBook', {
        id,
        name: `Book ${id}`,
        slug: id.toLowerCase(),
        defaultLevel: 'none',
    })

/** These read only, as the caller: `register.test.ts` has their cases. */
type Reads = 'registerStart'

/** Each other function of books. tsc fails for an export of `rpc.ts` with no case. */
const FUNCTIONS: Record<Exclude<keyof typeof functions, Reads>, Case> = {
    // It reads with full authority, so it is held to the same live checks as a write
    partyBalance: {
        refusal: noAccess,
        allowed: 'reader',
        reads: true,
        run: by =>
            call(by, 'books.partyBalance', {
                book: ledger.books.main,
                party: 'customer',
                id: newId(),
            }),
    },
    createBook: { refusal: noAccess, allowed: 'books', run: by => newBook(by) },
    deleteBook: {
        refusal: noAccess,
        allowed: 'books',
        run: (by, _draft, book) => call(by, 'books.deleteBook', { id: book }),
    },
    importAccounts: {
        refusal: readOnly,
        allowed: 'manager',
        run: by =>
            call(by, 'books.importAccounts', {
                book: ledger.books.main,
                rows: [
                    { id: newId(), name: `N ${newId()}`, type: 'bank', detail_type: 'checking' },
                ],
            }),
    },
    postJournalEntry: {
        refusal: readOnly,
        allowed: 'manager',
        run: (by, { id, revision }) => call(by, 'books.postEntry', { id, revision }),
    },
    voidJournalEntry: {
        refusal: readOnly,
        allowed: 'manager',
        onPosted: true,
        run: (by, { id }) => call(by, 'books.voidEntry', { id }),
    },
    reverseJournalEntry: {
        refusal: readOnly,
        allowed: 'manager',
        onPosted: true,
        run: (by, { id }) =>
            call(by, 'books.reverseEntry', { id, newId: newId(), date: '2030-06-01' }),
    },
    openingEquityAccount: {
        refusal: readOnly,
        allowed: 'manager',
        run: by => call(by, 'books.openingEquityAccount', { book: ledger.books.main }),
    },
    // It asks for the level `admin`: a reader gets its own refusal
    rebuildBalances: {
        refusal: notAdmin,
        allowed: 'books',
        run: (by, _draft, book) => call(by, 'books.rebuildBalances', { book }),
    },
}

const writes = Object.entries(FUNCTIONS).filter(([, { reads }]) => !reads)

test.each(writes)('%s refuses a reader', async (_name, { refusal, run }) => {
    const draft = await ledger.draft(lines)
    const reader = await ledger.person('reader')
    await expect(run(reader, draft, ledger.books.main)).rejects.toMatchObject(refusal)
    expect(await ledger.server.records.get(ENTRIES, draft.id)).toMatchObject({ status: 'draft' })
})

/** A guest with no level, with a membership of `main` or with none. */
async function guest(role: 'read_only' | 'bookkeeper' | null) {
    const client = await clients.signIn('guest')
    if (role) {
        await insert(await ledger.person('owner'), 'books/book_members', {
            id: newId(),
            book: ledger.books.main,
            user: client.id,
            role,
        })
    }
    return client
}

// A function writes with full authority, so no guard of core runs: it names the share of the book itself
test.each(
    Object.entries(FUNCTIONS)
)('%s for a guest with no level: only as a member of the book, and no admin call', async (_name, {
    allowed,
    reads,
    onPosted,
    run,
}) => {
    const draft = await ledger.draft(lines)
    if (onPosted) await ledger.post(draft)
    const book = newId()
    await newBook(await ledger.person('books'), book)
    await expect(run(await guest(null), draft, book)).rejects.toMatchObject(noAccess)
    const isOfBookkeeper = allowed === 'manager'
    const asReader = run(await guest('read_only'), draft, book)
    if (reads) await asReader
    else await expect(asReader).rejects.toMatchObject(isOfBookkeeper ? readOnly : noAccess)
    const answer = run(await guest('bookkeeper'), draft, book)
    if (isOfBookkeeper || reads) await answer
    else await expect(answer).rejects.toMatchObject(noAccess)
})

// A stale row of the access gives the guest nothing: each function reads the membership
describe.each([
    { name: 'no membership', slug: null, role: '' },
    { name: 'a membership that reads', slug: 'main', role: 'read_only' },
    { name: 'a membership of another book', slug: 'second', role: 'bookkeeper' },
] as const)('for a guest with a stale row and $name', ({ slug, role }) => {
    // A function that reads passes by the membership alone: the control that the stale row is not what refuses
    test.each(Object.entries(FUNCTIONS))('%s is held to the membership', async (_name, {
        allowed,
        reads,
        onPosted,
        run,
    }) => {
        const draft = await ledger.draft(lines)
        if (onPosted) await ledger.post(draft)
        const book = newId()
        await newBook(await ledger.person('books'), book)
        const client = await clients.signIn('guest')
        if (slug) {
            await insert(await ledger.person('owner'), 'books/book_members', {
                id: newId(),
                book: ledger.books[slug],
                user: client.id,
                role,
            })
        }
        for (const target of [ledger.books.main, book]) {
            await staleAccess(ledger.server, ledger.owner, client.id, target)
        }
        const isReader = role === 'read_only'
        const answer = run(client, draft, book)
        if (isReader && reads) await answer
        else {
            const refusal = isReader && allowed === 'manager' ? readOnly : noAccess
            await expect(answer).rejects.toMatchObject(refusal)
        }
    })
})

// The row of the level with no hook, so the rows of `book_access` stay: the function reads the live rows
test.each(
    Object.entries(FUNCTIONS)
)('%s refuses a person with the level none, before the rows of the access follow', async (_name, {
    allowed,
    onPosted,
    run,
}) => {
    const by = await ledger.person(allowed)
    const book = newId()
    await newBook(await ledger.person('books'), book)
    const draft = await ledger.draft(lines)
    if (onPosted) await ledger.post(draft)
    const row = newId()
    ledger.raw(
        'INSERT INTO core_org_pkg_access (id, user, pkg, access) VALUES (?, ?, ?, ?)',
        row,
        by.id,
        'books',
        'none'
    )
    try {
        await expect(run(by, draft, book)).rejects.toMatchObject(noAccess)
    } finally {
        ledger.raw('DELETE FROM core_org_pkg_access WHERE id = ?', row)
    }
    // The control: the same call with no row
    await run(by, draft, book)
})

describe('a post reads the live rows', () => {
    const post = async (by: Client, draft: Draft, refusal: object) => {
        await expect(ledger.post(draft, by)).rejects.toMatchObject(refusal)
        expect(await ledger.server.records.get(ENTRIES, draft.id)).toMatchObject({
            status: 'draft',
        })
    }

    // The account that takes the difference is made at its first call, so a refused call makes none
    const equity = async (by: Client, book: string) => {
        const made = () =>
            ledger.raw(
                `SELECT id FROM books_accounts WHERE book = ? AND detail_type = 'opening_balance_equity'`,
                book
            ).length
        const before = made()
        await expect(call(by, 'books.openingEquityAccount', { book })).rejects.toMatchObject(
            readOnly
        )
        expect(made()).toBe(before)
    }

    test('an archived book takes no post and gets no equity account', async () => {
        const draft = await ledger.draft(lines)
        // As the owner: the rows of the person who makes the change follow in the write. Those of a person who is no
        // member follow a change of server code with a job, and the next test writes as the owner
        const archive = (archived: boolean) =>
            update(ledger.owner, 'books/books', ledger.books.main, { archived })
        await archive(true)
        try {
            await post(await ledger.person('manager'), draft, readOnly)
            await equity(await ledger.person('manager'), ledger.books.main)
        } finally {
            await archive(false)
        }
    })

    test('read-only package access posts nothing and makes no equity account', async () => {
        const limited = await ledger.person('limited')
        const draft = await ledger.draft(lines)
        await ledger.server.records.create('core/org_pkg_access', {
            user: limited.id,
            pkg: 'books',
            access: 'readonly',
        })
        await post(limited, draft, readOnly)
        await equity(limited, ledger.books.main)
    })

    // The membership goes with no hook, so the row of `book_access` stays: the state before the rows follow
    test('a removed admin posts, voids, reverses and rebuilds nothing before the rows follow', async () => {
        const book = ledger.books.second
        const admin = await ledger.person('other')
        const own: LineOf[] = [
            [await ledger.account('bank', {}, book), 100, 0],
            [await ledger.account('bank', {}, book), 0, 100],
        ]
        const draft = await ledger.draft(own, {}, book)
        const posted = await ledger.draft(own, {}, book)
        await ledger.post(posted)
        const member = (await rows(ledger.owner, 'books/book_members')).find(
            (row: Row) => row.user === admin.id
        )
        ledger.raw('DELETE FROM books_book_members WHERE id = ?', String(member?.id))
        expect(
            ledger.raw(
                'SELECT level FROM books_book_access WHERE user = ? AND book = ?',
                admin.id,
                book
            )
        ).toHaveLength(1)
        await post(admin, draft, noAccess)
        for (const name of [
            'voidJournalEntry',
            'reverseJournalEntry',
            'rebuildBalances',
        ] as const) {
            await expect(FUNCTIONS[name].run(admin, posted, book)).rejects.toMatchObject(noAccess)
        }
        expect(await ledger.server.records.get(ENTRIES, posted.id)).toMatchObject({
            status: 'posted',
        })
        expect(
            ledger.raw('SELECT id FROM books_journal_entries WHERE reverses = ?', posted.id)
        ).toEqual([])
    })
})
