// The search of the journal list: the words of the memo and of the number, the last one also by its start, as the client sends them
import type { SubscriptionQuery } from '@ferrobase/client'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { searchTextOf } from '../shared/search-text'
import { type Ledger, startLedger } from '../tests/ledger-world'

const ENTRIES = 'books/journal_entries'

let ledger: Ledger
const ids: Record<string, string> = {}

/** The names of the entries that the list finds for a typed text. */
async function found(typed: string): Promise<string[]> {
    const query: SubscriptionQuery = {
        where: null,
        search: { text: searchTextOf(typed), prefix: true },
        orderBy: [{ field: 'id', direction: 'asc', nulls: 'last' }],
        limit: 50,
    }
    const rows = await new Promise<string[]>((resolve, reject) => {
        const end = ledger.owner.connection.subscribe(ENTRIES, query, {
            onSnapshot(all) {
                resolve(all.map(row => String(row.id)))
                queueMicrotask(() => end())
            },
            onDelta() {},
            onInsert() {},
            onUpdate() {},
            onDelete() {},
            onError: reject,
        })
    })
    return Object.keys(ids).filter(name => rows.includes(ids[name] ?? ''))
}

beforeAll(async () => {
    ledger = await startLedger()
    const bank = await ledger.account('bank')
    const equity = await ledger.account('equity')
    const posted = async (name: string, memo: string, prefix: string, next: number) => {
        // The prefix and the next number are a setting of the book
        ledger.raw(
            `UPDATE books_doc_sequences SET prefix = ?, next_number = ? WHERE book = ? AND doc_type = 'journal'
            RETURNING id`,
            prefix,
            next,
            ledger.books.main
        )
        const draft = await ledger.draft(
            [
                [bank, 100, 0],
                [equity, 0, 100],
            ],
            { memo }
        )
        await ledger.post(draft)
        ids[name] = draft.id
    }
    await posted('plain', 'Rent for the office', '', 7)
    await posted('long', 'Payroll', '', 1012)
    await posted('zeros', 'Insurance', 'JE-00', 5)
    await posted('year', 'Supplies', '2027-', 31)
})

afterAll(() => ledger?.stop())

/** The ids of all entries that `person` gets from the list, with a search or without. */
async function visibleTo(person: Parameters<Ledger['person']>[0], typed: string | null) {
    const { connection } = await ledger.person(person)
    const query: SubscriptionQuery = {
        where: null,
        ...(typed === null ? {} : { search: { text: searchTextOf(typed), prefix: true } }),
        orderBy: [{ field: 'id', direction: 'asc', nulls: 'last' }],
        limit: 50,
    }
    return new Promise<string[]>(resolve => {
        const end = connection.subscribe(ENTRIES, query, {
            onSnapshot(all) {
                resolve(all.map(row => String(row.id)))
                queueMicrotask(() => end())
            },
            onDelta() {},
            onInsert() {},
            onUpdate() {},
            onDelete() {},
            // A person with no access can be refused: then the person sees nothing
            onError: () => resolve([]),
        })
    })
}

describe('the search gives a person no more than the list does', () => {
    // `other` is a member, who reads this book by its default level
    test.each([
        'owner',
        'reader',
        'keeper',
        'manager',
        'books',
        'other',
    ] as const)('%s', async person => {
        const seen = await visibleTo(person, null)
        expect(seen.length).toBeGreaterThan(0)
        expect(await visibleTo(person, 'rent')).toEqual(seen.filter(id => id === ids.plain))
    })

    test('a guest with no role in the book gets no entry of it', async () => {
        expect(await visibleTo('guest', null)).toEqual([])
        expect(await visibleTo('guest', 'rent')).toEqual([])
    })
})

describe('the memo', () => {
    test.each(['rent', 'Ren', 'OFFICE', 'rent off', 'office ren'])('%s finds it', async typed => {
        expect(await found(typed)).toEqual(['plain'])
    })

    test.each([
        'ent',
        'ffice',
        'off ren',
    ])('%s, a middle or a start before the last word, finds nothing', async typed => {
        expect(await found(typed)).toEqual([])
    })
})

describe('the number, as it is typed', () => {
    test('a number of one digit is found by the whole number', async () => {
        expect(await found('7')).toEqual(['plain'])
    })

    test('a number is found by its start', async () => {
        expect(await found('1012')).toEqual(['long'])
        expect(await found('10')).toEqual(['long'])
    })

    test.each([
        'JE-005',
        'je-005',
        'je 005',
        'je-00',
    ])('a prefix with a hyphen and zeros: %s', async typed => {
        expect(await found(typed)).toEqual(['zeros'])
    })

    test('a prefix of digits, with the whole number', async () => {
        expect(await found('2027-31')).toContain('year')
    })
})
