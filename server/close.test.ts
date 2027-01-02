// The close date of a book: a post on or before it needs an unexpired override of that book

import { newId, type Row } from '@ferrobase/client'
import { type Client, rows, update } from '@tinycld/core/server-test-helpers'
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'vitest'
import {
    DAY,
    type Draft,
    ENTRIES,
    expectCleanBooks,
    type Ledger,
    type LineOf,
    startLedger,
} from '../tests/ledger-world'

const SETTINGS = 'books/settings'
const OVERRIDES = 'books/close_overrides'
const CLOSED_THROUGH = '2030-05-31'
const HOUR = 3_600_000

let ledger: Ledger
let lines: LineOf[] = []
let keeper: Client
let mainSettings = ''

beforeAll(async () => {
    ledger = await startLedger()
    lines = [
        [await ledger.account('bank'), 100, 0],
        [await ledger.account('bank'), 0, 100],
    ]
    keeper = await ledger.person('keeper')
    const found = await rows(ledger.owner, SETTINGS)
    mainSettings = String(found.find(row => row.book === ledger.books.main)?.id)
    await update(ledger.owner, SETTINGS, mainSettings, { close_date: CLOSED_THROUGH })
})

afterEach(() => expectCleanBooks(ledger))

afterAll(async () => {
    await ledger?.stop()
})

const closed = (day: string, through = CLOSED_THROUGH) => ({
    code: 'rejected',
    reason: 'post_closed',
    message: `The books are closed through ${through}. Ask a Books admin for a close-date override to post on ${day}.`,
})

const override = (user: string, expires: number, book = ledger.books.main) =>
    ledger.server.records.create(OVERRIDES, {
        id: newId(),
        book,
        user,
        reason: 'A late bill',
        expires_at: expires,
    })

const entry = async (id: string) => (await ledger.server.records.get(ENTRIES, id)) as Row

describe('a post in a closed period', () => {
    test('is refused, on the day of the close date too', async () => {
        for (const date of [DAY, CLOSED_THROUGH]) {
            const draft = await ledger.draft(lines, { date })
            await expect(ledger.post(draft, keeper)).rejects.toMatchObject(closed(date))
            expect(await entry(draft.id)).toMatchObject({ status: 'draft' })
        }
    })

    test('an override lets the same user post, and the entry names it', async () => {
        const draft = await ledger.draft(lines)
        const { id } = await override(keeper.id, Date.now() + HOUR)
        await ledger.post(draft, keeper)
        expect(await entry(draft.id)).toMatchObject({ status: 'posted', close_override: id })
        // The override of one person opens nothing for another
        const other = await ledger.draft(lines)
        await expect(ledger.post(other)).rejects.toMatchObject(closed(DAY))
        await ledger.server.records.update(OVERRIDES, id, { expires_at: Date.now() - HOUR })
    })

    test('an expired override does not open it', async () => {
        const draft = await ledger.draft(lines)
        await expect(ledger.post(draft, keeper)).rejects.toMatchObject(closed(DAY))
    })

    test('an override of another book does not open this book', async () => {
        await override(keeper.id, Date.now() + HOUR, ledger.books.second)
        const draft = await ledger.draft(lines)
        await expect(ledger.post(draft, keeper)).rejects.toMatchObject(closed(DAY))
    })

    test('a day after the close date records no override', async () => {
        await override(ledger.owner.id, Date.now() + HOUR)
        const draft = await ledger.draft(lines, { date: '2030-06-01' })
        await ledger.post(draft)
        expect(await entry(draft.id)).toMatchObject({ status: 'posted', close_override: null })
    })

    test('the close date of one book does not close another book', async () => {
        const book = ledger.books.second
        const own: LineOf[] = [
            [await ledger.account('bank', {}, book), 100, 0],
            [await ledger.account('bank', {}, book), 0, 100],
        ]
        const draft = await ledger.draft(own, {}, book)
        await expect(ledger.post(draft)).resolves.toMatchObject({ total: 100 })
    })

    test('an auto-reverse date in the closed period is refused', async () => {
        const draft = await ledger.draft(lines, {
            date: '2030-05-01',
            auto_reverse_on: '2030-05-20',
        })
        await override(keeper.id, Date.now() + HOUR)
        await expect(ledger.post(draft, keeper)).rejects.toMatchObject({
            reason: 'post_auto_reverse',
            message: `The books are closed through ${CLOSED_THROUGH}, so the auto-reverse date must be after it.`,
        })
    })
})

// The post reads the close date in its transaction, so a settings write and a post have an order
test('a close date that is set while posts run: each post that comes second is refused', async () => {
    const drafts: Draft[] = []
    for (let n = 0; n < 10; n++) drafts.push(await ledger.draft(lines, { date: '2030-07-15' }))
    // This person has no override
    const manager = await ledger.person('manager')
    const posts = drafts.slice(0, 5).map(draft => ledger.post(draft, manager))
    const close = update(ledger.owner, SETTINGS, mainSettings, { close_date: '2030-07-31' })
    posts.push(...drafts.slice(5).map(draft => ledger.post(draft, manager)))
    const results = await Promise.allSettled(posts)
    await close

    const seqOf = (table: string, id: string) =>
        Number(
            ledger.raw<{ seq: number }>(`SELECT _seq AS seq FROM ${table} WHERE id = ?`, id)[0]?.seq
        )
    const closedAt = seqOf('books_settings', mainSettings)
    for (const [at, result] of results.entries()) {
        const id = drafts[at]?.id ?? ''
        const { status } = await entry(id)
        if (result.status === 'fulfilled') {
            expect(status).toBe('posted')
            // A post that passed committed before the close date did
            expect(seqOf('books_journal_entries', id)).toBeLessThan(closedAt)
        } else {
            expect(result.reason).toMatchObject(closed('2030-07-15', '2030-07-31'))
            expect(status).toBe('draft')
        }
    }
    const late = await ledger.draft(lines, { date: '2030-07-15' })
    await expect(ledger.post(late, manager)).rejects.toMatchObject(
        closed('2030-07-15', '2030-07-31')
    )
})
