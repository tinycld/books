// `books.postEntry`: what a post writes, and each of its refusals with the text that a person reads

import { newId, type Row } from '@ferrobase/client'
import { rows } from '@tinycld/core/server-test-helpers'
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'vitest'
import {
    ACCOUNTS,
    DAY,
    type Draft,
    ENTRIES,
    expectBalanced,
    type Ledger,
    LINES,
    type LineOf,
    startLedger,
} from '../tests/ledger-world'

const LARGEST = 9_007_199_254_740_991
const LARGEST_LINE = 1_000_000_000_000_000
const BALANCES = 'books/account_balances'
const TOTALS = 'books/account_totals'

let ledger: Ledger
let cash = ''
let bank = ''
let income = ''
let rent = ''
let equity = ''

beforeAll(async () => {
    ledger = await startLedger()
    cash = await ledger.account('bank', { name: 'Till', name_key: ':till' })
    bank = await ledger.account('bank')
    income = await ledger.account('income', { name: 'Fees', name_key: ':fees' })
    rent = await ledger.account('expense', { name: 'Office rent', name_key: ':office rent' })
    equity = await ledger.account('equity')
})

afterEach(() => expectBalanced(ledger))

afterAll(async () => {
    await ledger?.stop()
})

const refused = (reason: string, message?: string, field?: string) => ({
    code: 'rejected',
    reason,
    ...(message === undefined ? {} : { message }),
    ...(field === undefined ? {} : { field }),
})

const pair = (amount = 100): LineOf[] => [
    [cash, amount, 0],
    [bank, 0, amount],
]

const stored = async (id: string) => (await ledger.server.records.get(ENTRIES, id)) as Row
const line = async (id: string) => (await ledger.server.records.get(LINES, id)) as Row
const entryRows = (entry: string) =>
    ledger.raw('SELECT * FROM books_journal_lines WHERE entry = ? ORDER BY position, id', entry)

const nextNumber = (docType = 'journal', book = ledger.books.main) =>
    Number(
        ledger.raw<{ next: number }>(
            'SELECT next_number AS next FROM books_doc_sequences WHERE book = ? AND doc_type = ?',
            book,
            docType
        )[0]?.next
    )

/** Each row that a post can write. */
const written = () =>
    [
        'books_account_balances',
        'books_account_totals',
        'books_accounts',
        'books_doc_sequences',
        'core_audit_logs',
    ].map(table => ledger.raw(`SELECT * FROM "${table}" ORDER BY id`))

/** The post is refused with this answer, and it leaves each row as it was. */
async function expectRefusal(
    draft: { id: string; revision: number },
    refusal: object,
    by = ledger.owner
) {
    const before = written()
    const entry = await stored(draft.id)
    const lines = entryRows(draft.id)
    await expect(ledger.post(draft, by)).rejects.toMatchObject(refusal)
    expect(await stored(draft.id)).toEqual(entry)
    expect(entryRows(draft.id)).toEqual(lines)
    expect(written()).toEqual(before)
}

const logOf = async (id: string) =>
    (await rows(ledger.owner, 'core/audit_logs')).filter(row => row.resource_id === id)

describe('a post', () => {
    test('takes a number and states the entry', async () => {
        const draft = await ledger.draft(pair(5000))
        const next = nextNumber()
        const answer = await ledger.post(draft)

        expect(answer).toEqual({
            sequence: next,
            number: String(next),
            total: 5000,
            revision: draft.revision + 1,
        })
        expect(await stored(draft.id)).toMatchObject({
            status: 'posted',
            sequence: next,
            number: String(next),
            number_key: next,
            total: 5000,
            revision: draft.revision + 1,
            seen: draft.revision,
            posted_by: ledger.owner.id,
            created_by: ledger.owner.id,
            posted_at: expect.anything(),
            close_override: null,
        })
    })

    test('stamps each line of its entry and no other line', async () => {
        const draft = await ledger.draft(pair())
        const other = await ledger.draft(pair())
        await ledger.post(draft)
        for (const id of draft.lines) {
            expect(await line(id)).toMatchObject({
                posted: true,
                date: DAY,
                currency: 'USD',
                card_payment: false,
                doc_type: 'journal',
            })
        }
        for (const id of other.lines) expect(await line(id)).toMatchObject({ posted: false })
    })

    // One entry of the log for each saved document: the post is one, and no save of a draft
    test('writes one entry of the log with the person', async () => {
        const keeper = await ledger.person('keeper')
        const draft = await ledger.draft(pair(700))
        const { number } = await ledger.post(draft, keeper)
        const log = await logOf(draft.id)

        expect(log.map(row => row.verb).sort()).toEqual(['created', 'posted'])
        expect(log.find(row => row.verb === 'posted')).toMatchObject({
            resource_type: ENTRIES,
            resource_label: `Journal entry ${number}`,
            actor: keeper.id,
            metadata: { book: ledger.books.main, total: 700, lines: 2, date: DAY },
        })
        expect(await stored(draft.id)).toMatchObject({ posted_by: keeper.id })
    })

    // A3 writes lines with SQL and then posts, so the total of the entry is not always the sum of its lines
    test('stores the sum of the lines that it checks as the total', async () => {
        const draft = await ledger.draft(pair())
        ledger.raw(
            `UPDATE books_journal_lines SET debit = debit * 5, credit = credit * 5 WHERE entry = ?`,
            draft.id
        )
        await expect(ledger.post(draft)).resolves.toMatchObject({ total: 500 })
        expect(await stored(draft.id)).toMatchObject({ total: 500 })
        const log = await logOf(draft.id)
        expect(log.find(row => row.verb === 'posted')?.metadata).toMatchObject({ total: 500 })
    })

    test('of a transfer takes a number of the transfers', async () => {
        const draft = await ledger.draft(
            [
                [cash, 0, 100],
                [bank, 100, 0],
            ],
            { doc_type: 'transfer' }
        )
        const next = nextNumber('transfer')
        expect(await ledger.post(draft)).toMatchObject({ number: `TR-${next}`, sequence: next })
    })

    test('of another book takes the numbers of that book', async () => {
        const book = ledger.books.second
        const first = await ledger.account('bank', {}, book)
        const second = await ledger.account('bank', {}, book)
        const draft = await ledger.draft(
            [
                [first, 100, 0],
                [second, 0, 100],
            ],
            {},
            book
        )
        const main = nextNumber()
        expect(await ledger.post(draft)).toMatchObject({ number: '1', sequence: 1 })
        expect(nextNumber()).toBe(main)
    })
})

describe('a second call and a stale call', () => {
    test('a second call with the same revision gives the first answer', async () => {
        const draft = await ledger.draft(pair())
        const first = await ledger.post(draft)
        const next = nextNumber()
        expect(await ledger.post(draft)).toEqual(first)
        expect(nextNumber()).toBe(next)
    })

    test('two posts of one draft give one number and the same answer', async () => {
        const draft = await ledger.draft(pair())
        const next = nextNumber()
        const [first, second] = await Promise.all([ledger.post(draft), ledger.post(draft)])
        expect(second).toEqual(first)
        expect(nextNumber()).toBe(next + 1)
    })

    test('two posts at one time get two numbers in a row', async () => {
        const drafts: Draft[] = []
        // One connection takes only some calls at one time
        for (let n = 0; n < 8; n++) drafts.push(await ledger.draft(pair()))
        const next = nextNumber()
        const posted = await Promise.all(drafts.map(draft => ledger.post(draft)))
        expect(posted.map(({ sequence }) => sequence).sort((a, b) => a - b)).toEqual(
            drafts.map((_, at) => next + at)
        )
    })

    test('a stale revision is refused', async () => {
        const draft = await ledger.draft(pair())
        await expectRefusal(
            { id: draft.id, revision: draft.revision - 1 },
            refused(
                'conflict_revision',
                'This entry changed after you opened it. Load it again, then review it before you save or post.'
            )
        )
    })

    test('an old revision of a posted entry gives the conflict text', async () => {
        const draft = await ledger.draft(pair())
        await ledger.post(draft)
        await expectRefusal(
            { id: draft.id, revision: draft.revision - 1 },
            refused(
                'conflict_revision',
                'This entry changed after you opened it. Load it again, then review it before you save or post.'
            )
        )
    })

    test('a post of a void entry is refused', async () => {
        const draft = await ledger.draft(pair())
        await ledger.server.records.update(ENTRIES, draft.id, { status: 'void', number: '900' })
        await expectRefusal(
            draft,
            refused('entry_not_draft', 'Journal entry 900 cannot go from void to posted.')
        )
    })
})

describe('the lines', () => {
    const change = (set: string, id: string) =>
        ledger.raw(`UPDATE books_journal_lines SET ${set} WHERE id = ?`, id)

    // Only the hook of the lines holds this link at a write
    test('a line of another book is refused', async () => {
        const draft = await ledger.draft(pair())
        change(`book = '${ledger.books.second}'`, String(draft.lines[0]))
        await expectRefusal(
            draft,
            refused('post_line', 'This belongs to a different book.', 'lines.0')
        )
    })

    test.each<[string, () => LineOf[]]>([
        ['one line', () => [[cash, 100, 0]]],
        ['no line', () => []],
    ])('%s is refused', async (_name, lines) => {
        await expectRefusal(
            await ledger.draft(lines()),
            refused('post_lines', 'A journal entry needs at least two lines.')
        )
    })

    // No write of a record makes the next entries: the server refuses each one before
    test('more than 1,000 lines are refused', async () => {
        const draft = await ledger.draft(pair())
        ledger.raw(
            `WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i + 1 FROM n WHERE i < 998)
             INSERT INTO books_journal_lines (id, book, entry, account, debit, credit, position)
             SELECT '01J' || printf('%023d', n.i), ?, ?, ?, 1, 0, 3 + n.i FROM n`,
            ledger.books.main,
            draft.id,
            cash
        )
        await expectRefusal(
            draft,
            refused('post_lines', 'A journal entry can have at most 1000 lines.')
        )
        ledger.raw('DELETE FROM books_journal_lines WHERE entry = ?', draft.id)
    })

    test.each<[string, string, string]>([
        ['a negative amount', 'debit = -5', 'Line 1: amounts cannot be negative.'],
        [
            'an amount above the largest line',
            `debit = ${LARGEST_LINE + 1}`,
            'Line 1: the amount is too large.',
        ],
    ])('%s is refused', async (_name, set, message) => {
        const draft = await ledger.draft(pair())
        change(set, draft.lines[0] as string)
        await expectRefusal(draft, refused('post_line', message, 'lines.0'))
    })

    test('a line with a debit and a credit is refused', async () => {
        const draft = await ledger.draft([
            [cash, 100, 100],
            [bank, 0, 0],
        ])
        await expectRefusal(
            draft,
            refused(
                'post_line',
                'Line 1 has both a debit and a credit. Use one per line.',
                'lines.0'
            )
        )
    })

    test('the first bad line in the order of the lines is named', async () => {
        const draft = await ledger.draft([...pair(), [cash, 0, 0], [bank, 50, 50]])
        await expectRefusal(
            draft,
            refused(
                'post_line',
                'Line 3 has no amount. Enter an amount or remove the line.',
                'lines.2'
            )
        )
    })

    test('a line on an account of another book is refused', async () => {
        const other = await ledger.account('bank', {}, ledger.books.second)
        const draft = await ledger.draft(pair())
        change(`account = '${other}'`, draft.lines[1] as string)
        await expectRefusal(
            draft,
            refused('post_line', 'Line 2: the account does not exist.', 'lines.1')
        )
    })

    test('a line on an inactive account is refused', async () => {
        const closed = await ledger.account('bank', { name: 'Old bank', name_key: ':old bank' })
        const draft = await ledger.draft([
            [cash, 100, 0],
            [closed, 0, 100],
        ])
        await ledger.server.records.update(ACCOUNTS, closed, { inactive: true })
        await expectRefusal(
            draft,
            refused('post_line', 'Line 2: account Old bank is inactive.', 'lines.1')
        )
    })

    test('a line on an account of another currency is refused', async () => {
        const foreign = await ledger.account('bank')
        const draft = await ledger.draft([
            [cash, 100, 0],
            [foreign, 0, 100],
        ])
        ledger.raw(`UPDATE books_accounts SET currency = 'EUR' WHERE id = ?`, foreign)
        await expectRefusal(
            draft,
            refused('post_line', 'Line 2: its currency does not match the entry (USD).', 'lines.1')
        )
    })

    test('an entry that does not balance is refused', async () => {
        const draft = await ledger.draft([
            [cash, 1000, 0],
            [bank, 0, 900],
        ])
        await expectRefusal(
            draft,
            refused(
                'post_balance',
                'Debits (10.00) do not equal credits (9.00). The entry is out of balance by 1.00.'
            )
        )
    })

    test('a total above the largest amount is refused', async () => {
        const amounts = Array<number>(10).fill(LARGEST_LINE)
        const draft = await ledger.draft([
            ...amounts.map((amount): LineOf => [cash, amount, 0]),
            ...amounts.map((amount): LineOf => [bank, 0, amount]),
        ])
        await expectRefusal(
            draft,
            refused(
                'post_total',
                'The entry total (100000000000000.00) is more than the largest amount Books can store (90071992547409.91).'
            )
        )
    })
})

describe('the days', () => {
    const change = (set: string, id: string) =>
        ledger.raw(`UPDATE books_journal_entries SET ${set} WHERE id = ?`, id)

    test.each([
        ['2030-02-30', 'Date: "2030-02-30" is not a date in YYYY-MM-DD form.'],
        ['1899-12-31', 'Date: "1899-12-31" is before 1900, the first year Books accepts.'],
    ])('the day %s is refused', async (day, message) => {
        const draft = await ledger.draft(pair())
        change(`date = '${day}'`, draft.id)
        await expectRefusal(draft, refused('post_date', message, 'date'))
    })

    test('the first day of 1900 posts', async () => {
        const draft = await ledger.draft(pair(), { date: '1900-01-01' })
        await expect(ledger.post(draft)).resolves.toMatchObject({ total: 100 })
    })

    const autoReverse = (message: string) =>
        refused('post_auto_reverse', message, 'auto_reverse_on')

    test('an auto-reverse date that is not after the entry date is refused', async () => {
        const draft = await ledger.draft(pair(), { auto_reverse_on: DAY })
        await expectRefusal(
            draft,
            autoReverse('The auto-reverse date must be after the entry date.')
        )
    })

    test('an auto-reverse date that is no day is refused', async () => {
        const draft = await ledger.draft(pair())
        change(`auto_reverse_on = 'soon'`, draft.id)
        await expectRefusal(
            draft,
            autoReverse('Auto-reverse date: "soon" is not a date in YYYY-MM-DD form.')
        )
    })

    test('a reversal does not reverse automatically', async () => {
        const target = await ledger.draft(pair())
        const draft = await ledger.draft(pair(), { auto_reverse_on: '2030-06-01' })
        await ledger.server.records.update(ENTRIES, draft.id, { reverses: target.id })
        await expectRefusal(draft, autoReverse('A reversal cannot itself reverse automatically.'))
    })
})

describe('an entry on an income or expense account', () => {
    const retained = (book: string) =>
        ledger.raw<{ id: string; number: string | null }>(
            `SELECT id, number FROM books_accounts WHERE book = ? AND detail_type = 'retained_earnings'`,
            book
        )

    test('makes the Retained earnings account, one time', async () => {
        const book = ledger.books.third
        ledger.raw(`UPDATE books_settings SET ownership = 'corporation' WHERE book = ?`, book)
        const till = await ledger.account('bank', {}, book)
        const fees = await ledger.account('income', {}, book)
        expect(retained(book)).toEqual([])

        for (let n = 0; n < 2; n++) {
            const draft = await ledger.draft(
                [
                    [till, 100, 0],
                    [fees, 0, 100],
                ],
                {},
                book
            )
            await ledger.post(draft)
        }
        expect(retained(book).map(row => row.number)).toEqual(['3500'])
    })

    // The history of a record finds its book in the entry of the log
    test('writes one entry of the log for the account, with the person and the book', async () => {
        const book = ledger.books.second
        const keeper = await ledger.person('other')
        const till = await ledger.account('bank', {}, book)
        const fees = await ledger.account('income', {}, book)
        expect(retained(book)).toEqual([])
        const draft = await ledger.draft(
            [
                [till, 100, 0],
                [fees, 0, 100],
            ],
            {},
            book
        )
        await ledger.post(draft, keeper)

        const [made] = retained(book)
        expect(await logOf(String(made?.id))).toMatchObject([
            {
                verb: 'created',
                resource_type: ACCOUNTS,
                resource_label: 'Retained earnings',
                actor: keeper.id,
                metadata: { book },
            },
        ])
    })

    // The overflow is found after the account is made. A book of its own, which no other test gave the account
    test('a refused post makes no account', async () => {
        const book = newId()
        await ledger.owner.connection.call('books.createBook', {
            id: book,
            name: 'Full',
            slug: `a-${book.slice(-12).toLowerCase()}`,
            defaultLevel: 'none',
        })
        const till = await ledger.account('bank', {}, book)
        const fees = await ledger.account('income', {}, book)
        const full = await ledger.server.records.create(BALANCES, {
            id: newId(),
            book,
            account: till,
            period: '2030-05',
            month_start: '2030-05-01',
            debit_total: LARGEST - 50,
            credit_total: 0,
            currency: 'USD',
        })
        const draft = await ledger.draft(
            [
                [till, 100, 0],
                [fees, 0, 100],
            ],
            {},
            book
        )
        await expect(ledger.post(draft)).rejects.toMatchObject(refused('post_overflow'))
        expect(retained(book)).toEqual([])

        // The control: the same post makes the account when it passes
        await ledger.server.records.delete(BALANCES, full.id)
        await ledger.post(draft)
        expect(retained(book)).toHaveLength(1)
    })
})

describe('a month or a total at the largest amount', () => {
    const overflow = (name: string) =>
        refused(
            'post_overflow',
            `Posting this entry would take the balance of ${name} for 2030-05 past the largest amount Books can store (90071992547409.91).`
        )

    // The rows of other posts hold the account near the limit: a fixture, which no entry of the ledger makes
    async function full(collection: string, name: string, set: Row) {
        const account = await ledger.account('bank', { name })
        const row = { book: ledger.books.main, account, currency: 'USD', ...set }
        const { id } = await ledger.server.records.create(collection, row)
        return { account, drop: () => ledger.server.records.delete(collection, id) }
    }

    test('a post that takes a month past the limit is refused and changes nothing', async () => {
        const month = { period: '2030-05', month_start: '2030-05-01' }
        const totals = { debit_total: LARGEST - 50, credit_total: 0 }
        const { account, drop } = await full(BALANCES, 'Full month', { ...month, ...totals })
        const draft = await ledger.draft([
            [account, 100, 0],
            [rent, 0, 100],
        ])
        await expectRefusal(draft, overflow('Full month'))
        await drop()
    })

    test('a post that takes a total past the limit is refused and changes nothing', async () => {
        const totals = { debit_total: 0, credit_total: LARGEST - 50 }
        const { account, drop } = await full(TOTALS, 'Full total', totals)
        const draft = await ledger.draft([
            [cash, 100, 0],
            [account, 0, 100],
        ])
        await expectRefusal(draft, overflow('Full total'))
        await drop()
    })

    test('a post that takes a month to the limit passes', async () => {
        const own = await ledger.account('bank')
        const other = await ledger.account('bank')
        const amounts = [...Array<number>(9).fill(LARGEST_LINE), LARGEST - 9 * LARGEST_LINE]
        const draft = await ledger.draft([
            ...amounts.map((amount): LineOf => [own, amount, 0]),
            ...amounts.map((amount): LineOf => [other, 0, amount]),
        ])
        await expect(ledger.post(draft)).resolves.toMatchObject({ total: LARGEST })
    })
})

describe('an opening entry', () => {
    const opening = (lines: LineOf[]) => ledger.draft(lines, { origin: 'opening_balance' })
    const drop = (id: string) => ledger.server.records.delete(ENTRIES, id)

    test('a line that repeats an account is refused', async () => {
        const draft = await opening([
            [cash, 100, 0],
            [equity, 0, 150],
            [cash, 50, 0],
        ])
        await expectRefusal(
            draft,
            refused(
                'opening_line',
                'Opening balances: line 3 repeats Till. Enter one amount for each account.',
                'lines.2'
            )
        )
        await drop(draft.id)
    })

    test('a line on an income or expense account is refused', async () => {
        const draft = await opening([
            [cash, 100, 0],
            [income, 0, 100],
        ])
        await expectRefusal(
            draft,
            refused(
                'opening_line',
                'Opening balances: line 2 is on Fees, an income or expense account. Use asset, liability and equity accounts.',
                'lines.1'
            )
        )
        await drop(draft.id)
    })

    // One test: a book has one opening entry
    test('a second opening entry is refused', async () => {
        const lines: LineOf[] = [
            [cash, 100, 0],
            [equity, 0, 100],
        ]
        const first = await opening(lines)
        const second = await opening(lines)
        const exists = (label: string) =>
            refused(
                'opening_exists',
                `Opening balances are already entered (${label}). Edit that entry.`
            )
        await expectRefusal(second, exists('a saved draft'))
        await drop(second.id)
        const { number } = await ledger.post(first)
        await expectRefusal(await opening(lines), exists(`Journal entry ${number}`))
    })
})

describe('a transfer', () => {
    const transfer = (lines: LineOf[], set: Row = {}) =>
        ledger.draft(lines, { doc_type: 'transfer', ...set })

    test.each<[string, () => LineOf[], string]>([
        [
            'three lines',
            () => [
                [cash, 0, 100],
                [bank, 50, 0],
                [equity, 50, 0],
            ],
            'A transfer has two lines: the account the money comes from and the account it goes to.',
        ],
        [
            'a debit on line 1',
            () => [
                [cash, 100, 0],
                [bank, 0, 100],
            ],
            'Line 1: a transfer moves money out of this account, so it takes a credit.',
        ],
        [
            'one account two times',
            () => [
                [cash, 0, 100],
                [cash, 100, 0],
            ],
            'Line 2: choose an account other than the one the money comes from.',
        ],
        [
            'an expense account',
            () => [
                [cash, 0, 100],
                [rent, 100, 0],
            ],
            'Line 2: Office rent cannot be used in a transfer. Choose a bank, credit card, asset, liability or equity account.',
        ],
    ])('with %s is refused', async (_name, lines, message) => {
        await expectRefusal(await transfer(lines()), refused('transfer_shape', message))
    })

    test('does not reverse automatically', async () => {
        const draft = await transfer(
            [
                [cash, 0, 100],
                [bank, 100, 0],
            ],
            { auto_reverse_on: '2030-06-01' }
        )
        await expectRefusal(
            draft,
            refused('transfer_shape', 'A transfer cannot reverse automatically.')
        )
    })
})

describe('a correction', () => {
    const posted = async () => {
        const draft = await ledger.draft(pair())
        const { number } = await ledger.post(draft)
        return { ...draft, number }
    }
    const correction = (replaces: string) => ledger.draft(pair(200), { replaces })
    const change = (set: string, id: string) =>
        ledger.raw(`UPDATE books_journal_entries SET ${set} WHERE id = ?`, id)

    test.each<[string, string, (name: string) => string]>([
        ['a void entry', `status = 'void'`, name => `${name} is void and cannot be edited.`],
        [
            'the entry of a void',
            `origin = 'void_reversal'`,
            name => `${name} records a void and cannot be edited.`,
        ],
        [
            'an opening balance entry',
            `origin = 'opening_balance'`,
            () => 'An opening balance entry can be edited only on the Opening balances screen.',
        ],
        [
            'an entry of another origin',
            `origin = 'reversal'`,
            () => 'A correction must have the same origin as the entry it replaces.',
        ],
    ])('of %s is refused', async (_name, set, message) => {
        const original = await posted()
        const draft = await correction(original.id)
        change(set, original.id)
        await expectRefusal(
            draft,
            refused('correct_target', message(`Journal entry ${original.number}`), 'replaces')
        )
        change(`status = 'posted', origin = 'manual'`, original.id)
    })

    // The void of the original comes with `books.voidEntry`. Until then a correction does not post
    test('of a posted entry does not post yet, and changes nothing', async () => {
        const original = await posted()
        await expectRefusal(await correction(original.id), { code: 'server_error' })
    })
})

describe('the call', () => {
    const noAccess = refused('book_no_access', 'You do not have access to this book.')

    test('of an entry that is not there is refused', async () => {
        await expect(ledger.post({ id: newId(), revision: 1 })).rejects.toMatchObject(noAccess)
    })

    test('of a book that the caller cannot read gives the same answer', async () => {
        const draft = await ledger.draft(pair())
        await expectRefusal(draft, noAccess, await ledger.person('guest'))
    })

    test.each([
        { id: 'short', revision: 1 },
        { id: newId(), revision: -1 },
        { id: newId(), revision: 1.5 },
    ])('with the values %j is refused', async args => {
        await expect(ledger.post(args)).rejects.toMatchObject(
            refused('bad_arguments', 'The request is not valid.')
        )
    })
})
