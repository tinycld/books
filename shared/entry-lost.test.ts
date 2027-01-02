import { describe, expect, it } from 'vitest'
import { judgeLost, type StoredEntry } from './entry-lost'

const line = (id: string, debit: number, position: number) => ({
    id,
    account: 'a',
    debit,
    credit: 0,
    memo: '',
    position,
})

const sent = {
    date: '2030-05-10',
    memo: 'mine',
    autoReverseOn: '',
    lines: [line('1', 100, 0), line('2', 200, 1)],
}

const stored = (set: Partial<StoredEntry> = {}): StoredEntry => ({
    ...sent,
    status: 'draft',
    revision: 5,
    ...set,
})

describe('what the server has after a write that got no answer', () => {
    it('has no entry: the write did not arrive', () => {
        expect(judgeLost(null, sent, 0)).toBe('absent')
    })

    it('has what this form sent, whatever the revision and the order of the rows', () => {
        const found = stored({ revision: 9, lines: [...sent.lines].reverse() })
        expect(judgeLost(found, sent, 4)).toBe('ours')
    })

    it('has the entry of before: nobody wrote', () => {
        expect(judgeLost(stored({ memo: 'old' }), sent, 5)).toBe('untouched')
    })

    it.each<[string, Partial<StoredEntry>]>([
        ['another memo', { memo: 'theirs' }],
        ['another date', { date: '2030-05-11' }],
        ['another day of the reversal', { autoReverseOn: '2030-06-01' }],
        ['another amount', { lines: [line('1', 101, 0), line('2', 200, 1)] }],
        ['one line more', { lines: [...sent.lines, line('3', 1, 2)] }],
        ['one line less', { lines: [line('1', 100, 0)] }],
        [
            'another customer',
            { lines: [{ ...line('1', 100, 0), customer: 'c' }, line('2', 200, 1)] },
        ],
        ['another vendor', { lines: [line('1', 100, 0), { ...line('2', 200, 1), vendor: 'v' }] }],
        ['a void', { status: 'void' }],
    ])('has %s: another person wrote', (_name, set) => {
        expect(judgeLost(stored(set), sent, 4)).toBe('other')
    })

    it('has a posted entry, with any content', () => {
        expect(judgeLost(stored({ status: 'posted', memo: 'theirs' }), sent, 4)).toBe('posted')
    })
})
