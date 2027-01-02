// `books.voidEntry`, `books.reverseEntry` and the post of a correction: what each writes, and each refusal with the text
// that a person reads

import { newId, type Row } from '@ferrobase/client'
import { type Client, rows, untilPasses, update } from '@tinycld/core/server-test-helpers'
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'vitest'
import {
    DAY,
    type Draft,
    ENTRIES,
    expectCleanBooks,
    type Ledger,
    LINES,
    type LineOf,
    startLedger,
} from '../tests/ledger-world'

const LARGEST = 9_007_199_254_740_991
const SETTINGS = 'books/settings'
const OVERRIDES = 'books/close_overrides'
const BALANCES = 'books/account_balances'
const CLOSED_THROUGH = '2028-05-31'
const OLD_DAY = '2028-05-10'

interface Voided {
    reversal: string
    number: string
}

interface Reversed extends Voided {
    sequence: number
}

let ledger: Ledger
let cash = ''
let bank = ''
let equity = ''
let mainSettings = ''

beforeAll(async () => {
    ledger = await startLedger()
    cash = await ledger.account('bank')
    bank = await ledger.account('bank')
    equity = await ledger.account('equity')
    const found = await rows(ledger.owner, SETTINGS)
    mainSettings = String(found.find(row => row.book === ledger.books.main)?.id)
})

afterEach(() => expectCleanBooks(ledger))

afterAll(async () => {
    await ledger?.stop()
})

const refused = (reason: string, message: string, field?: string) => ({
    code: 'rejected',
    reason,
    message,
    ...(field === undefined ? {} : { field }),
})

const closed = (day: string) =>
    refused(
        'post_closed',
        `The books are closed through ${CLOSED_THROUGH}. Ask a Books admin for a close-date override to post on ${day}.`
    )

const pair = (amount = 100): LineOf[] => [
    [cash, amount, 0],
    [bank, 0, amount],
]

const stored = async (id: string) => (await ledger.server.records.get(ENTRIES, id)) as Row

const linesOf = (entry: string) =>
    ledger
        .raw('SELECT * FROM books_journal_lines WHERE entry = ? ORDER BY position, id', entry)
        .map(row => ({ ...row }))

const logOf = async (id: string) =>
    (await rows(ledger.owner, 'core/audit_logs')).filter(row => row.resource_id === id)

const verbsOf = async (id: string) => (await logOf(id)).map(row => String(row.verb)).sort()

async function posted(lines = pair(), set: Row = {}) {
    const draft = await ledger.draft(lines, set)
    return { ...draft, ...(await ledger.post(draft)), revision: draft.revision + 1 }
}

const voidEntry = async (id: string, by: Client = ledger.owner) =>
    (await by.connection.call('books.voidEntry', { id })) as Voided

const reverse = async (id: string, set: Row = {}, by: Client = ledger.owner) =>
    (await by.connection.call('books.reverseEntry', {
        id,
        newId: newId(),
        date: '2030-06-01',
        ...set,
    })) as Reversed

const correction = (replaces: string, lines = pair(200), set: Row = {}) =>
    ledger.draft(lines, { replaces, ...set })

/** Each row that a void, a reversal or a correction can write. */
const written = () =>
    [
        'books_journal_entries',
        'books_journal_lines',
        'books_account_balances',
        'books_account_totals',
        'books_doc_sequences',
        'core_audit_logs',
    ].map(table => ledger.raw(`SELECT * FROM "${table}" ORDER BY id`))

async function expectRefusal(call: () => Promise<unknown>, refusal: object) {
    const before = written()
    await expect(call()).rejects.toMatchObject(refusal)
    expect(written()).toEqual(before)
}

const keysOf = (id: string) => ({
    ...ledger.raw(
        'SELECT status, number, number_key, reversal_key, opening_key FROM books_journal_entries WHERE id = ?',
        id
    )[0],
})

const nextNumber = () =>
    Number(
        ledger.raw<{ next: number }>(
            `SELECT next_number AS next FROM books_doc_sequences WHERE book = ? AND doc_type = 'journal'`,
            ledger.books.main
        )[0]?.next
    )

/** Runs `run` while the main book is closed through `CLOSED_THROUGH`. */
async function whileClosed(run: () => Promise<void>) {
    await update(ledger.owner, SETTINGS, mainSettings, { close_date: CLOSED_THROUGH })
    try {
        await run()
    } finally {
        await update(ledger.owner, SETTINGS, mainSettings, { close_date: '' })
    }
}

async function override(user: string) {
    const { id } = await ledger.server.records.create(OVERRIDES, {
        id: newId(),
        book: ledger.books.main,
        user,
        reason: 'A late bill',
        expires_at: Date.now() + 3_600_000,
    })
    return { id, drop: () => ledger.server.records.delete(OVERRIDES, id) }
}

describe('a void', () => {
    test('keeps the number and dates the reversal in the old period', async () => {
        const entry = await posted(pair(500), { date: OLD_DAY, memo: 'A sale' })
        const next = nextNumber()
        const sourceLines = linesOf(entry.id)

        const answer = await voidEntry(entry.id)

        expect(answer).toEqual({ reversal: expect.any(String), number: entry.number })
        expect(nextNumber()).toBe(next)
        expect(await stored(entry.id)).toMatchObject({
            status: 'void',
            number: entry.number,
            number_key: null,
            revision: entry.revision + 1,
            seen: entry.revision,
            voided_by: ledger.owner.id,
            voided_at: expect.any(Number),
        })
        expect(await stored(answer.reversal)).toMatchObject({
            status: 'posted',
            origin: 'void_reversal',
            doc_type: 'journal',
            date: OLD_DAY,
            number: entry.number,
            sequence: entry.sequence,
            number_key: null,
            reversal_key: entry.id,
            reverses: entry.id,
            total: 500,
            memo: `Void of ${entry.number}`,
            posted_by: ledger.owner.id,
            revision: 1,
        })
        expect(linesOf(entry.id)).toEqual(sourceLines)
        expect(linesOf(answer.reversal)).toEqual(
            sourceLines.map(line => ({
                ...line,
                id: expect.stringMatching(/^[0-7][0-9A-HJKMNP-TV-Z]{25}$/),
                entry: answer.reversal,
                debit: line.credit,
                credit: line.debit,
                posted: 1,
                reverses_line: line.id,
                _version: expect.any(Number),
                _seq: expect.any(Number),
                ...('created' in line && { created: expect.anything() }),
                ...('updated' in line && { updated: expect.anything() }),
            }))
        )
    })

    test('writes one entry of the log, on the voided entry', async () => {
        const entry = await posted()
        const { reversal } = await voidEntry(entry.id)
        expect(await verbsOf(entry.id)).toEqual(['created', 'posted', 'voided'])
        expect(await logOf(reversal)).toEqual([])
        const log = (await logOf(entry.id)).find(row => row.verb === 'voided')
        expect(log).toMatchObject({
            resource_label: `Journal entry ${entry.number}`,
            actor: ledger.owner.id,
            metadata: { book: ledger.books.main, reversal },
        })
    })

    // The update is raw SQL, so a client that holds the entry must still learn of it
    test('reaches a live list of the entries', async () => {
        const entry = await posted()
        const updated: string[] = []
        const errors: unknown[] = []
        let isReady = false
        const end = ledger.owner.connection.subscribe(
            ENTRIES,
            { where: null },
            {
                onSnapshot: () => {
                    isReady = true
                },
                onInsert: () => {},
                onUpdate: row => {
                    if (row.id === entry.id) updated.push(String(row.status))
                },
                onDelete: () => {},
                onDelta: () => {},
                onError: error => errors.push(error),
            }
        )
        await untilPasses(() => expect(isReady).toBe(true))
        await voidEntry(entry.id)
        await untilPasses(() => expect(updated).toEqual(['void']))
        end()
        expect(errors).toEqual([])
    })

    test('a second void gives the first answer', async () => {
        const entry = await posted()
        const first = await voidEntry(entry.id)
        const before = written()
        expect(await voidEntry(entry.id)).toEqual(first)
        expect(written()).toEqual(before)
    })

    test('two voids at one time make one reversal', async () => {
        const entry = await posted()
        const [first, second] = await Promise.all([voidEntry(entry.id), voidEntry(entry.id)])
        expect(second).toEqual(first)
        expect(
            ledger.raw('SELECT id FROM books_journal_entries WHERE reverses = ?', entry.id)
        ).toHaveLength(1)
    })

    test('over an inactive account passes', async () => {
        const retired = await ledger.account('bank')
        const entry = await posted([
            [retired, 100, 0],
            [bank, 0, 100],
        ])
        await ledger.server.records.update('books/accounts', retired, { inactive: true })
        await expect(voidEntry(entry.id)).resolves.toMatchObject({ number: entry.number })
    })

    test('a draft is refused', async () => {
        const draft = await ledger.draft(pair())
        await expectRefusal(
            () => voidEntry(draft.id),
            refused('entry_not_posted', 'This journal entry cannot go from draft to void.')
        )
    })

    test('of the reversal of a void is refused', async () => {
        const entry = await posted()
        const { reversal } = await voidEntry(entry.id)
        await expectRefusal(
            () => voidEntry(reversal),
            refused(
                'void_of_void',
                `Journal entry ${entry.number} records a void. It cannot be voided.`
            )
        )
    })

    test('of a reversed entry is refused', async () => {
        const entry = await posted()
        const { number } = await reverse(entry.id)
        await expectRefusal(
            () => voidEntry(entry.id),
            refused(
                'void_reversed',
                `Journal entry ${entry.number} is reversed by entry ${number}. Void that reversal first.`
            )
        )
    })

    test('of the reversal frees the original to be reversed or voided again', async () => {
        const entry = await posted()
        const first = await reverse(entry.id)
        await voidEntry(first.reversal)
        expect(keysOf(first.reversal)).toMatchObject({ status: 'void', reversal_key: null })
        const second = await reverse(entry.id)
        expect(second.number).not.toBe(first.number)
        await voidEntry(second.reversal)
        await expect(voidEntry(entry.id)).resolves.toMatchObject({ number: entry.number })
    })

    test('of an entry of a document is refused', async () => {
        const entry = await posted()
        ledger.raw(`UPDATE books_journal_entries SET origin = 'document' WHERE id = ?`, entry.id)
        await expectRefusal(
            () => voidEntry(entry.id),
            refused(
                'void_document',
                `Journal entry ${entry.number} is posted and voided from its journal entry.`
            )
        )
    })

    test('of an entry that is not there is refused', async () => {
        await expectRefusal(
            () => voidEntry(newId()),
            refused('book_no_access', 'You do not have access to this book.')
        )
    })

    test('in a closed period is refused, and an override opens it', async () => {
        const entry = await posted(pair(), { date: OLD_DAY })
        await whileClosed(async () => {
            await expectRefusal(() => voidEntry(entry.id), closed(OLD_DAY))
            const { id, drop } = await override(ledger.owner.id)
            const { reversal } = await voidEntry(entry.id)
            expect(await stored(reversal)).toMatchObject({ close_override: id })
            await ledger.server.records.update(OVERRIDES, id, { expires_at: 1 })
            expect(drop).toBeDefined()
        })
    })

    test('past the largest amount takes all of it back', async () => {
        const full = await ledger.account('bank', { name: 'Full void' })
        const entry = await posted([
            [full, 100, 0],
            [bank, 0, 100],
        ])
        ledger.raw(
            `UPDATE books_account_balances SET credit_total = ? WHERE account = ?`,
            LARGEST - 50,
            full
        )
        const row = ledger.raw<{ id: string }>(
            'SELECT id FROM books_account_balances WHERE account = ?',
            full
        )[0]
        await expectRefusal(
            () => voidEntry(entry.id),
            refused(
                'post_overflow',
                'Posting this entry would take the balance of Full void for 2030-05 past the largest amount Books can store (90071992547409.91).'
            )
        )
        await ledger.server.records.update(BALANCES, String(row?.id), { credit_total: 0 })
    })

    // A read of the ids of the lines has a limit of 10,000 rows, which a void of this entry would pass
    test('of more lines than one read gives passes', async () => {
        const entry = await posted()
        ledger.raw(
            `WITH RECURSIVE n(i) AS (SELECT 3 UNION ALL SELECT i + 1 FROM n WHERE i < 10124)
             INSERT INTO books_journal_lines
                 (id, book, entry, account, debit, credit, memo, position, posted, date, currency, card_payment,
                  doc_type, reverses_line)
             SELECT substr(l.id, 1, 20) || printf('%06d', n.i), l.book, l.entry, l.account, 0, 0, l.memo, n.i, 1,
                 l.date, l.currency, l.card_payment, l.doc_type, NULL
             FROM n JOIN books_journal_lines AS l ON l.entry = ? AND l.position = 1`,
            entry.id
        )
        const { reversal } = await voidEntry(entry.id)
        expect(linesOf(reversal)).toHaveLength(10124)
    })
})

describe('a reversal', () => {
    test('posts the mirror on a new date with a new number', async () => {
        const entry = await posted(pair(2000), { date: '2030-05-31' })
        const next = nextNumber()
        const id = newId()

        const answer = await reverse(entry.id, { newId: id, date: '2030-06-01' })

        expect(answer).toEqual({ reversal: id, sequence: next, number: String(next) })
        expect(await stored(id)).toMatchObject({
            status: 'posted',
            origin: 'reversal',
            date: '2030-06-01',
            number: String(next),
            sequence: next,
            number_key: next,
            reversal_key: entry.id,
            reverses: entry.id,
            total: 2000,
            memo: `Reversal of ${entry.number}`,
            posted_by: ledger.owner.id,
        })
        expect(await stored(entry.id)).toMatchObject({ status: 'posted', revision: entry.revision })
        expect(
            linesOf(id).map(line => [line.account, line.debit, line.credit, line.date, line.posted])
        ).toEqual([
            [cash, 0, 2000, '2030-06-01', 1],
            [bank, 2000, 0, '2030-06-01', 1],
        ])
    })

    test('takes the memo of the caller, and writes one entry of the log on the new entry', async () => {
        const entry = await posted()
        const { reversal, number } = await reverse(entry.id, { memo: 'Wrong month' })
        expect(await stored(reversal)).toMatchObject({ memo: 'Wrong month' })
        expect(await verbsOf(entry.id)).toEqual(['created', 'posted'])
        expect(await logOf(reversal)).toMatchObject([
            {
                verb: 'created',
                actor: ledger.owner.id,
                resource_label: `Journal entry ${number}`,
                metadata: {
                    book: ledger.books.main,
                    origin: 'reversal',
                    reverses: entry.id,
                    reverses_label: `Journal entry ${entry.number}`,
                },
            },
        ])
    })

    test('a second call with the same id gives the first answer', async () => {
        const entry = await posted()
        const id = newId()
        const first = await reverse(entry.id, { newId: id })
        const before = written()
        expect(await reverse(entry.id, { newId: id })).toEqual(first)
        expect(written()).toEqual(before)
        const other = await posted()
        await expectRefusal(() => reverse(other.id, { newId: id }), {
            code: 'rejected',
            reason: 'conflict',
        })
    })

    // The first answer would say that the reversal is there
    test('a second call after the void of the reversal gets the text of a changed entry', async () => {
        const entry = await posted()
        const id = newId()
        await reverse(entry.id, { newId: id })
        await voidEntry(id)
        await expectRefusal(
            () => reverse(entry.id, { newId: id }),
            refused(
                'conflict_revision',
                'This entry changed after you opened it. Load it again, then review it before you save or post.'
            )
        )
    })

    test('an id of another book gets the answer of each used id', async () => {
        const entry = await posted()
        const book = ledger.books.second
        const theirs = await ledger.draft(
            [
                [await ledger.account('bank', {}, book), 100, 0],
                [await ledger.account('bank', {}, book), 0, 100],
            ],
            {},
            book
        )
        const used = await posted()
        const answer = refused('conflict', 'This reversal could not be saved. Try again.')
        for (const id of [theirs.id, used.id]) {
            await expectRefusal(() => reverse(entry.id, { newId: id }), answer)
        }
    })

    test.each<[string, (id: string) => Promise<unknown>]>([
        ['a void entry', voidEntry],
        ['a reversed entry', reverse],
    ])('a client deletes no line of %s', async (_name, undo) => {
        const entry = await posted()
        await undo(entry.id)
        const status = String((await stored(entry.id)).status)
        const message =
            status === 'void'
                ? `Journal entry ${entry.number} is void, so its lines cannot change.`
                : `Journal entry ${entry.number} is posted, so its lines cannot change. Void the entry or edit it instead.`
        const [line] = linesOf(entry.id)
        await expectRefusal(
            () =>
                ledger.owner.connection.write([
                    { op: 'delete', collection: LINES, id: String(line?.id) },
                ]),
            refused('line_fixed', message)
        )
    })

    test('two reversals at one time: one is refused', async () => {
        const entry = await posted()
        const results = await Promise.allSettled([reverse(entry.id), reverse(entry.id)])
        expect(results.map(result => result.status).sort()).toEqual(['fulfilled', 'rejected'])
    })

    test('a void and a reversal at one time: one is refused', async () => {
        const entry = await posted()
        const results = await Promise.allSettled([voidEntry(entry.id), reverse(entry.id)])
        expect(results.map(result => result.status).sort()).toEqual(['fulfilled', 'rejected'])
    })

    test('of the reversal names the root line, also for two lines at one position', async () => {
        const entry = await posted()
        ledger.raw('UPDATE books_journal_lines SET position = 1 WHERE entry = ?', entry.id)
        const roots = linesOf(entry.id).map(line => line.id)
        const first = await reverse(entry.id)
        const second = await reverse(first.reversal, { date: '2030-06-02' })
        for (const id of [first.reversal, second.reversal]) {
            expect(
                linesOf(id)
                    .map(line => line.reverses_line)
                    .sort()
            ).toEqual([...roots].sort())
        }
    })

    test('a client cannot change a line of a reversal', async () => {
        const entry = await posted()
        const { reversal } = await reverse(entry.id)
        const [line] = linesOf(reversal)
        await expectRefusal(() => update(ledger.owner, LINES, String(line?.id), { memo: 'x' }), {
            code: 'rejected',
        })
    })

    test.each<[string, Row, string, string?]>([
        [
            'before the entry',
            { date: '2030-05-09' },
            `A reversal cannot be dated before the entry it reverses (${DAY}).`,
            'date',
        ],
    ])('dated %s is refused', async (_name, set, message, field) => {
        const entry = await posted()
        await expectRefusal(() => reverse(entry.id, set), refused('reverse_target', message, field))
    })

    test('with no day is refused', async () => {
        const entry = await posted()
        await expectRefusal(() => reverse(entry.id, { date: '2030-02-30' }), {
            code: 'rejected',
            reason: 'post_date',
            field: 'date',
        })
    })

    test('of a draft, of a void, of a transfer and a second one are refused', async () => {
        const draft = await ledger.draft(pair())
        const target = (message: string) => refused('reverse_target', message)
        await expectRefusal(
            () => reverse(draft.id),
            target('Only a posted entry can be reversed. This journal entry is draft.')
        )
        const voided = await posted()
        const { reversal } = await voidEntry(voided.id)
        await expectRefusal(
            () => reverse(voided.id),
            target(`Only a posted entry can be reversed. Journal entry ${voided.number} is void.`)
        )
        await expectRefusal(
            () => reverse(reversal),
            target(`Journal entry ${voided.number} records a void and cannot be reversed.`)
        )
        // The money leaves the account of line 1
        const transfer = await posted(
            [
                [cash, 0, 100],
                [bank, 100, 0],
            ],
            { doc_type: 'transfer' }
        )
        await expectRefusal(
            () => reverse(transfer.id),
            target('A transfer cannot be reversed. Void it or edit it instead.')
        )
        const entry = await posted()
        const first = await reverse(entry.id)
        await expectRefusal(
            () => reverse(entry.id),
            target(`Journal entry ${entry.number} is already reversed by entry ${first.number}.`)
        )
    })

    test('in a closed period is refused', async () => {
        const entry = await posted(pair(), { date: OLD_DAY })
        await whileClosed(async () => {
            await expectRefusal(
                () => reverse(entry.id, { date: '2028-05-20' }),
                closed('2028-05-20')
            )
            await expect(reverse(entry.id, { date: '2028-06-01' })).resolves.toBeTruthy()
        })
    })
})

describe('a correction', () => {
    test('takes the number and voids the original', async () => {
        const original = await posted(pair(5000), { date: '2030-04-28' })
        const draft = await correction(original.id, pair(5500), { date: '2030-05-03' })
        const next = nextNumber()

        const answer = await ledger.post(draft)

        expect(answer).toMatchObject({
            number: original.number,
            sequence: original.sequence,
            total: 5500,
        })
        expect(nextNumber()).toBe(next)
        expect(keysOf(original.id)).toMatchObject({ status: 'void', number_key: null })
        expect(keysOf(draft.id)).toMatchObject({
            status: 'posted',
            number: original.number,
            number_key: original.sequence,
        })
        const [reversal] = ledger.raw<{ id: string }>(
            'SELECT id FROM books_journal_entries WHERE reverses = ?',
            original.id
        )
        expect(await stored(String(reversal?.id))).toMatchObject({
            origin: 'void_reversal',
            date: '2030-04-28',
            reversal_key: original.id,
        })
        expect(await verbsOf(original.id)).toEqual(['created', 'posted', 'voided'])
        expect(await verbsOf(draft.id)).toEqual(['created', 'posted'])
        // A second call after a lost answer
        const before = written()
        expect(await ledger.post(draft)).toEqual(answer)
        expect(written()).toEqual(before)
    })

    test('a second correction of one entry is refused', async () => {
        const original = await posted()
        const first = await correction(original.id)
        const second = await correction(original.id)
        await ledger.post(first)
        await expectRefusal(
            () => ledger.post(second),
            refused(
                'correct_target',
                `Journal entry ${original.number} is void and cannot be edited.`,
                'replaces'
            )
        )
    })

    test('two corrections at one time: one is refused', async () => {
        const original = await posted()
        const drafts: Draft[] = [await correction(original.id), await correction(original.id)]
        const results = await Promise.allSettled(drafts.map(draft => ledger.post(draft)))
        expect(results.map(result => result.status).sort()).toEqual(['fulfilled', 'rejected'])
    })

    test('a bad correction leaves the original posted', async () => {
        const original = await posted()
        const draft = await correction(original.id, [
            [cash, 100, 0],
            [bank, 0, 90],
        ])
        await expectRefusal(() => ledger.post(draft), { code: 'rejected', reason: 'post_balance' })
    })

    test('of a reversed entry is refused', async () => {
        const original = await posted()
        const draft = await correction(original.id)
        const { number } = await reverse(original.id)
        await expectRefusal(
            () => ledger.post(draft),
            refused(
                'void_reversed',
                `Journal entry ${original.number} is reversed by entry ${number}. Void that reversal first.`
            )
        )
    })

    test('checks the day of the original against the close date', async () => {
        const original = await posted(pair(), { date: OLD_DAY })
        const draft = await correction(original.id, pair(200), { date: '2028-06-02' })
        await whileClosed(async () => {
            await expectRefusal(() => ledger.post(draft), closed(OLD_DAY))
        })
    })

    test('checks its own day against the close date', async () => {
        const original = await posted(pair(), { date: '2028-06-02' })
        const draft = await correction(original.id, pair(200), { date: OLD_DAY })
        await whileClosed(async () => {
            await expectRefusal(() => ledger.post(draft), closed(OLD_DAY))
        })
    })

    test('of an opening entry posts under its number', async () => {
        const opening: LineOf[] = [
            [cash, 100, 0],
            [equity, 0, 100],
        ]
        const original = await posted(opening, { origin: 'opening_balance' })
        const draft = await correction(original.id, opening, { origin: 'opening_balance' })
        await expect(ledger.post(draft)).resolves.toMatchObject({ number: original.number })
        // One opening entry is not void
        expect(
            ledger.raw(
                `SELECT id FROM books_journal_entries
                 WHERE origin = 'opening_balance' AND status <> 'void'`
            )
        ).toHaveLength(1)
        await voidEntry(draft.id)
    })
})
