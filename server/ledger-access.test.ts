// Each function of books reads the live rows of the caller in its own transaction

import { newId, type Row } from '@ferrobase/client'
import { type Client, rows } from '@tinycld/core/server-test-helpers'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { type Draft, ENTRIES, type Ledger, type LineOf, startLedger } from '../tests/ledger-world'
import type * as functions from './rpc'

let ledger: Ledger
let lines: LineOf[] = []

beforeAll(async () => {
    ledger = await startLedger()
    lines = [
        [await ledger.account('bank'), 100, 0],
        [await ledger.account('bank'), 0, 100],
    ]
})

afterAll(async () => {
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

const call = (by: Client, name: string, args: unknown) => by.connection.call(name, args as null)

interface Case {
    refusal: object
    run(by: Client, draft: Draft): Promise<unknown>
}

/** Each function of books, as a reader of the book `main` calls it. tsc fails for an export of `rpc.ts` with no case. */
const FUNCTIONS: Record<keyof typeof functions, Case> = {
    createBook: {
        refusal: noAccess,
        run: by =>
            call(by, 'books.createBook', {
                id: newId(),
                name: 'Mine',
                slug: 'mine',
                defaultLevel: 'none',
            }),
    },
    deleteBook: {
        refusal: noAccess,
        run: by => call(by, 'books.deleteBook', { id: ledger.books.main }),
    },
    importAccounts: {
        refusal: readOnly,
        run: by =>
            call(by, 'books.importAccounts', {
                book: ledger.books.main,
                rows: [{ id: newId(), name: 'Mine', type: 'bank', detail_type: 'checking' }],
            }),
    },
    postJournalEntry: {
        refusal: readOnly,
        run: (by, { id, revision }) => call(by, 'books.postEntry', { id, revision }),
    },
    voidJournalEntry: {
        refusal: readOnly,
        run: (by, { id }) => call(by, 'books.voidEntry', { id }),
    },
    reverseJournalEntry: {
        refusal: readOnly,
        run: (by, { id }) =>
            call(by, 'books.reverseEntry', { id, newId: newId(), date: '2030-06-01' }),
    },
    openingEquityAccount: {
        refusal: readOnly,
        run: by => call(by, 'books.openingEquityAccount', { book: ledger.books.main }),
    },
}

test.each(Object.entries(FUNCTIONS))('%s refuses a reader', async (_name, { refusal, run }) => {
    const draft = await ledger.draft(lines)
    await expect(run(await ledger.person('reader'), draft)).rejects.toMatchObject(refusal)
    expect(await ledger.server.records.get(ENTRIES, draft.id)).toMatchObject({ status: 'draft' })
})

describe('a post reads the live rows', () => {
    const post = async (by: Client, draft: Draft, refusal: object) => {
        await expect(ledger.post(draft, by)).rejects.toMatchObject(refusal)
        expect(await ledger.server.records.get(ENTRIES, draft.id)).toMatchObject({
            status: 'draft',
        })
    }

    test('an archived book takes no post', async () => {
        const draft = await ledger.draft(lines)
        const archive = (archived: boolean) =>
            ledger.server.records.update('books/books', ledger.books.main, { archived })
        await archive(true)
        try {
            await post(await ledger.person('manager'), draft, readOnly)
        } finally {
            await archive(false)
        }
    })

    test('read-only package access posts nothing', async () => {
        const limited = await ledger.person('limited')
        const draft = await ledger.draft(lines)
        await ledger.server.records.create('core/org_pkg_access', {
            user: limited.id,
            pkg: 'books',
            access: 'readonly',
        })
        await post(limited, draft, readOnly)
    })

    // The membership goes with no hook, so the row of `book_access` stays: the state before the rows follow
    test('a removed admin posts, voids and reverses nothing before the rows follow', async () => {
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
        for (const name of ['voidJournalEntry', 'reverseJournalEntry'] as const) {
            await expect(FUNCTIONS[name].run(admin, posted)).rejects.toMatchObject(noAccess)
        }
        expect(await ledger.server.records.get(ENTRIES, posted.id)).toMatchObject({
            status: 'posted',
        })
        expect(
            ledger.raw('SELECT id FROM books_journal_entries WHERE reverses = ?', posted.id)
        ).toEqual([])
    })
})
