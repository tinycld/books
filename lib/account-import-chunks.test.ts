import { describe, expect, test } from 'vitest'
import type { ImportRow } from '../shared/account-import'
import { importChunks } from './account-import-chunks'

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

    test('says which row has a parent that is not there', () => {
        expect(() => importChunks([row(4, 'A', 'Gone')], [], ids(), 200)).toThrow(
            'The parent account could not be found.'
        )
    })
})
