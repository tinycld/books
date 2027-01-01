import { describe, expect, test } from 'vitest'
import type { ImportRow } from '../shared/account-import'
import { importChunks, importOutcome, rowIds } from './account-import-chunks'

describe('importOutcome', () => {
    const outcome = (sent: string[], answered: string[], present: string[], total = 3) =>
        importOutcome({
            total,
            sent: new Set(sent),
            answered: new Set(answered),
            present: new Set(present),
        })

    test('counts a sent id that the list has, also with no answer', () => {
        expect(outcome(['a', 'b', 'c'], ['a'], ['b', 'c'])).toEqual({
            created: 3,
            isComplete: true,
        })
    })

    test('counts an answered id that the list does not have yet', () => {
        expect(outcome(['a', 'b'], ['a', 'b'], [])).toEqual({ created: 2, isComplete: false })
    })

    test('does not count a sent id with no answer that the list lacks', () => {
        expect(outcome(['a', 'b', 'c'], ['a'], [])).toEqual({ created: 1, isComplete: false })
    })
})

const row = (line: number, name: string, parentPath = ''): ImportRow => ({
    line,
    status: 'ready',
    reason: null,
    name,
    number: '',
    type: 'bank',
    detail_type: 'checking',
    parentPath,
    description: '',
    inactive: false,
})

const existing = [
    {
        id: 'old',
        name: 'Assets',
        number: '',
        type: 'bank',
        parent: '',
        inactive: false,
    },
]

function ids() {
    let next = 0
    return () => `id${++next}`
}

describe('importChunks', () => {
    test('names the parent of a row by its id, in the chart or in the file', () => {
        const rows = [row(1, 'Child', 'Assets'), row(2, 'Grandchild', 'Assets:Child')]
        const [chunk] = importChunks(rows, existing, ids(), 200)
        expect(chunk.map(each => [each.line, each.account.id, each.account.parent])).toEqual([
            [1, 'id1', 'old'],
            [2, 'id2', 'id1'],
        ])
    })

    test('cuts the rows into calls of the limit, a parent before its child', () => {
        const rows = [row(1, 'A'), row(2, 'B'), row(3, 'C', 'A')]
        const chunks = importChunks(rows, [], ids(), 2)
        expect(chunks.map(chunk => chunk.map(each => each.line))).toEqual([[1, 2], [3]])
        expect(chunks[1][0].account.parent).toBe('id1')
    })

    // The server answers a second call with the same ids as the first one
    test('a repeat gives each row the id that it had', () => {
        const idOf = rowIds(ids())
        const rows = [row(1, 'A'), row(2, 'B', 'A')]
        const first = importChunks(rows, [], idOf, 200)
        expect(importChunks(rows, [], idOf, 200)).toEqual(first)
        expect(importChunks([row(3, 'C')], [], idOf, 200)[0][0].account.id).toBe('id3')
    })

    test('says which row has a parent that is not there', () => {
        expect(() => importChunks([row(4, 'A', 'Gone')], [], ids(), 200)).toThrow(
            'The parent account could not be found.'
        )
    })
})
