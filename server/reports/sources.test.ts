// The sources of the reports of books: what each one gives, and who reads it. `server/reports/sources.ts`

import { rows } from '@tinycld/core/server-test-helpers'
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest'
import { DAY, type Ledger, type LineOf, startLedger } from '../../tests/ledger-world'
import { type RunAnswer, reportCalls, TODAY, type Who } from '../../tests/report-calls'

const path = (...names: string[]) => ({
    path: names.map((name, at) => (at < names.length - 1 ? { link: name } : { field: name })),
})
const column = (id: string, ...names: string[]) => ({ id, ...path(...names) })

/** The lines with the name of the account, and how many lines the entry of each has. */
const LINES_SPEC = {
    version: 4,
    source: 'books.journal_lines',
    columns: [
        column('memo', 'memo'),
        column('account', 'account', 'name'),
        {
            id: 'count',
            formula: {
                op: 'lookup',
                source: 'books.journal_lines',
                where: {
                    op: 'eq',
                    args: [{ path: [{ link: 'entry' }] }, { outer: [{ link: 'entry' }] }],
                },
                value: path('id'),
                pick: 'count',
            },
        },
        column('debit', 'debit'),
    ],
}

const POSTED = { op: 'eq', args: [path('posted'), { value: true }] }

/** As `LINES_SPEC`, with a choice of accounts whose options come from the accounts. */
const CHOICE_SPEC = {
    ...LINES_SPEC,
    params: [
        {
            id: 'accounts',
            type: 'choice',
            label: 'Accounts',
            multiple: true,
            optionsFrom: {
                source: 'books.accounts',
                value: [{ field: 'id' }],
                label: [{ field: 'name' }],
            },
        },
    ],
    filter: { op: 'in', args: [{ path: [{ link: 'account' }] }, { param: 'accounts' }] },
}

const namesSpec = (source: string, field: string) => ({
    version: 4,
    source,
    columns: [column('name', field)],
})

let ledger: Ledger
let calls: ReturnType<typeof reportCalls>
/** Accounts of the book `main` and of the book `second`, by id. */
let mainBank = ''
let secondBank = ''
let mainLines: LineOf[] = []
let secondLines: LineOf[] = []

async function postWithMemo(book: string, lines: LineOf[], memo: string) {
    const draft = await ledger.draft(lines, { memo }, book)
    for (const line of draft.lines)
        await ledger.server.records.update('books/journal_lines', line, { memo })
    const stored = await ledger.server.records.get('books/journal_entries', draft.id)
    await ledger.post({ id: draft.id, revision: Number(stored?.revision) })
    return draft
}

beforeAll(async () => {
    ledger = await startLedger()
    calls = reportCalls(ledger)
    const { main, second } = ledger.books
    mainBank = await ledger.account('bank', { name: 'Main bank', full_name: 'Main bank' })
    const mainCash = await ledger.account('bank', { name: 'Main cash', full_name: 'Main cash' })
    secondBank = await ledger.account(
        'bank',
        { name: 'Second bank', full_name: 'Second bank' },
        second
    )
    const secondCash = await ledger.account(
        'bank',
        { name: 'Second cash', full_name: 'Second cash' },
        second
    )
    mainLines = [
        [mainBank, 100, 0],
        [mainCash, 0, 100],
    ]
    secondLines = [
        [secondBank, 700, 0],
        [secondCash, 0, 700],
    ]
    await postWithMemo(main, mainLines, 'of main')
    await postWithMemo(second, secondLines, 'of second')
})

afterAll(async () => {
    await ledger?.stop()
})

const cells = (body: RunAnswer, id: string) =>
    (body.rows ?? []).filter(row => row.kind === 'detail').map(row => row.cells[id] ?? null)

/** The memos of the lines that a run of a person gives, or the status of the refusal. */
async function memos(who: Who, book: string) {
    const answer = await calls.run(who, book, LINES_SPEC)
    return answer.status === 200 ? [...new Set(cells(answer.body, 'memo'))].sort() : answer.status
}

const noBook = { status: 400, message: 'Choose a book.' }
const notYours = { status: 403, message: 'You cannot read this book.' }
const shown = ({ status, body }: { status: number; body: RunAnswer }) => ({
    status,
    message: body.error?.message,
})

/** The three routes that run a report, for one person and one book. */
async function threeRoutes(who: Who, book: string | undefined) {
    return {
        run: await calls.run(who, book, CHOICE_SPEC),
        options: await calls.options(who, book, CHOICE_SPEC, 'accounts'),
        export: await calls.exportOf(who, book, CHOICE_SPEC),
    }
}

async function expectThree(who: Who, book: string | undefined, want: object) {
    const answers = await threeRoutes(who, book)
    for (const [route, answer] of Object.entries(answers)) {
        expect(shown(answer), `${route}: ${answer.text.slice(0, 500)}`).toEqual(want)
    }
}

const passes = { status: 200, message: undefined }

describe('the catalog', () => {
    test('has the four sources with their labels', async () => {
        const { fetch } = await calls.session('reader')
        const answer = await fetch('/api/core/reports/sources')
        const { sources } = (await answer.json()) as { sources: { key: string; label: string }[] }
        expect(
            sources.filter(({ key }) => key.startsWith('books.')).map(s => [s.key, s.label])
        ).toEqual([
            ['books.account_balances', 'Monthly account balances'],
            ['books.accounts', 'Accounts'],
            ['books.journal_entries', 'Journal entries'],
            ['books.journal_lines', 'Journal lines'],
        ])
    })
})

describe('the book of a run', () => {
    test('a run with no book, or an empty one, gives 400 on each route', async () => {
        await expectThree('owner', ledger.books.main, passes)
        await expectThree('owner', undefined, noBook)
        await expectThree('owner', '', noBook)
    })

    test('a run with a book that is not there gives 403 on each route', async () => {
        await expectThree('keeper', 'nobookhasthisid', notYours)
    })

    test('a run with a book of another person gives 403 on each route', async () => {
        const { main, second } = ledger.books
        await expectThree('keeper', main, passes)
        await expectThree('keeper', second, notYours)
        await expectThree('other', second, passes)
    })
})

describe('the rows of a book', () => {
    // The owner reads each book, so only the scope keeps the books apart
    test('the rows of one book never show in a run of another', async () => {
        const { main, second } = ledger.books
        expect(await memos('owner', main)).toEqual(['of main'])
        expect(await memos('owner', second)).toEqual(['of second'])
        const names = async (book: string, source: string, field: string) => {
            const { body } = await calls.run('owner', book, namesSpec(source, field))
            return cells(body, 'name').sort()
        }
        expect(await names(main, 'books.journal_entries', 'memo')).toEqual(['of main'])
        const accounts = await names(main, 'books.accounts', 'name')
        expect(accounts).toContain('Main bank')
        expect(accounts).not.toContain('Second bank')
        expect(await names(main, 'books.account_balances', 'debit_total')).toEqual([0, 100])
    })

    test('the options of Accounts name only the accounts of the book', async () => {
        const { main, second } = ledger.books
        const labels = async (book: string) => {
            const { body } = await calls.options('owner', book, CHOICE_SPEC, 'accounts')
            return (body.options ?? []).map(option => option.label)
        }
        expect(await labels(main)).toContain('Main bank')
        expect(await labels(main)).not.toContain('Second bank')
        expect(await labels(second)).toContain('Second bank')
        expect(await labels(second)).not.toContain('Main bank')
    })

    // No write of a record makes a line that names a row of another book, so SQL on the file does
    test('a link from a line does not reach an account of another book', async () => {
        const { main } = ledger.books
        const accounts = async () => {
            const { body } = await calls.run('owner', main, LINES_SPEC)
            return cells(body, 'account').sort()
        }
        expect(await accounts()).toEqual(['Main bank', 'Main cash'])
        const move = (from: string, to: string) =>
            ledger.raw(
                'UPDATE books_journal_lines SET account = ? WHERE account = ? AND book = ? RETURNING id',
                to,
                from,
                main
            )
        move(mainBank, secondBank)
        try {
            expect(await accounts()).toEqual(['Main cash', null])
        } finally {
            move(secondBank, mainBank)
        }
    })

    test('a lookup from a line does not count a line of another book', async () => {
        const { main, second } = ledger.books
        const counts = async () => {
            const { body } = await calls.run('owner', main, LINES_SPEC)
            return cells(body, 'count')
        }
        expect(await counts()).toEqual([2, 2])
        const [own] = ledger.raw<{ entry: string }>(
            'SELECT entry FROM books_journal_lines WHERE book = ? LIMIT 1',
            main
        )
        const [other] = ledger.raw<{ id: string; entry: string }>(
            'SELECT id, entry FROM books_journal_lines WHERE book = ? LIMIT 1',
            second
        )
        const move = (entry: string) =>
            ledger.raw(
                'UPDATE books_journal_lines SET entry = ? WHERE id = ? RETURNING id',
                entry,
                other?.id ?? ''
            )
        move(own?.entry ?? '')
        try {
            expect(await counts()).toEqual([2, 2])
        } finally {
            move(other?.entry ?? '')
        }
    })

    test('a draft line does not show in a report of posted lines', async () => {
        const { main } = ledger.books
        const { id } = await ledger.draft(mainLines, { memo: 'a draft' }, main)
        const posted = await calls.run('owner', main, { ...LINES_SPEC, filter: POSTED })
        expect(cells(posted.body, 'memo')).toEqual(['of main', 'of main'])
        const all = await calls.run('owner', main, LINES_SPEC)
        expect(cells(all.body, 'memo')).toHaveLength(4)
        await ledger.server.records.delete('books/journal_entries', id)
    })
})

describe('who runs a report', () => {
    test.each(['owner', 'manager', 'books', 'keeper', 'reader'] as const)('%s', async who => {
        await expectThree(who, ledger.books.main, passes)
        expect(await memos(who, ledger.books.main)).toEqual(['of main'])
    })

    test('an admin of the organization reads each book, and a member not', async () => {
        const { id } = await calls.session('limited')
        const { second } = ledger.books
        expect(await memos('limited', second)).toBe(403)
        const setRole = (role: string) => ledger.server.records.update('users', id, { role })
        await setRole('admin')
        try {
            await vi.waitFor(async () =>
                expect(await memos('limited', second)).toEqual(['of second'])
            )
        } finally {
            await setRole('member')
        }
    })

    test('a person with the level none in Books gets 403 on each route', async () => {
        const { main } = ledger.books
        const { id } = await calls.session('keeper')
        await expectThree('keeper', main, passes)
        const level = await ledger.server.records.create('core/org_pkg_access', {
            user: id,
            pkg: 'books',
            access: 'none',
        })
        try {
            await expectThree('keeper', main, notYours)
        } finally {
            await ledger.server.records.delete('core/org_pkg_access', level.id)
        }
    })

    test('a guest with a membership runs the report of that book and of no other', async () => {
        const { main, second } = ledger.books
        const { id } = await calls.session('guest')
        await expectThree('guest', main, notYours)
        await ledger.server.records.create('core/org_pkg_access', {
            user: id,
            pkg: 'books',
            access: 'full',
        })
        await ledger.server.records.create('books/book_members', {
            book: main,
            user: id,
            role: 'bookkeeper',
        })
        await vi.waitFor(async () => expect(await memos('guest', main)).toEqual(['of main']))
        await expectThree('guest', main, passes)
        await expectThree('guest', second, notYours)
    })
})

describe('a person whose access ends', () => {
    /** The milliseconds from the end of the write to the first run that refuses. */
    async function timeToRefuse(end: () => Promise<unknown>, who: Who, book: string) {
        await end()
        const start = performance.now()
        await vi.waitFor(async () => expect(await memos(who, book)).toBe(403), { interval: 1 })
        return Math.round(performance.now() - start)
    }

    test('gets 403 at the next run', async () => {
        const { second } = ledger.books
        const owner = await ledger.person('owner')
        const { id } = await calls.session('reader')
        const times: Record<string, number[]> = { membership: [], level: [] }
        const join = async () => {
            const member = await ledger.server.records.create('books/book_members', {
                book: second,
                user: id,
                role: 'read_only',
            })
            await vi.waitFor(async () =>
                expect(await memos('reader', second)).toEqual(['of second'])
            )
            return member.id
        }
        for (let turn = 0; turn < 3; turn++) {
            const member = await join()
            const end = () =>
                owner.connection.write(
                    [{ op: 'delete', collection: 'books/book_members', id: member }],
                    { jsonFields: new Set() }
                )
            times.membership?.push(await timeToRefuse(end, 'reader', second))
        }
        for (let turn = 0; turn < 3; turn++) {
            const member = await join()
            let level = ''
            const end = async () => {
                const row = await ledger.server.records.create('core/org_pkg_access', {
                    user: id,
                    pkg: 'books',
                    access: 'none',
                })
                level = row.id
            }
            times.level?.push(await timeToRefuse(end, 'reader', second))
            await ledger.server.records.delete('core/org_pkg_access', level)
            await ledger.server.records.delete('books/book_members', member)
        }
        expect(await rows(owner, 'books/book_members')).not.toEqual([])
        process.stdout.write(`time to refuse, ms: ${JSON.stringify(times)}\n`)
        for (const ms of [...(times.membership ?? []), ...(times.level ?? [])]) {
            expect(ms).toBeLessThan(1000)
        }
    })
})

describe('the head of a report', () => {
    const spec = {
        version: 4,
        source: 'books.journal_entries',
        params: [
            {
                id: 'period',
                type: 'dateRange',
                label: 'Period',
                default: { preset: 'thisFiscalYearToDate' },
            },
        ],
        columns: [column('total', 'total')],
        filter: { op: 'between', args: [path('date'), { param: 'period' }] },
    }

    async function setSettings(values: Record<string, unknown>) {
        const [found] = ledger.raw<{ id: string }>(
            'SELECT id FROM books_settings WHERE book = ?',
            ledger.books.main
        )
        await ledger.server.records.update('books/settings', found?.id ?? '', values)
    }

    test('the heading is the business name, else the name of the book', async () => {
        const heading = async () =>
            (await calls.run('reader', ledger.books.main, spec)).body.heading
        await setSettings({ business_name: '' })
        expect(await heading()).toBe('Main')
        await setSettings({ business_name: 'Acme LLC' })
        expect(await heading()).toBe('Acme LLC')
    })

    test('the fiscal year of a book that starts in July', async () => {
        const period = async () =>
            (await calls.run('reader', ledger.books.main, spec)).body.params?.[0]
        expect(await period()).toMatchObject({ from: '2030-01-01', to: TODAY })
        expect(DAY < TODAY).toBe(true)
        await setSettings({ fiscal_year_start_month: 7 })
        expect(await period()).toMatchObject({ from: '2029-07-01', to: TODAY })
    })
})
