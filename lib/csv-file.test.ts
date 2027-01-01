import { describe, expect, test } from 'vitest'
import { readableCsv } from './csv-file'

describe('readableCsv', () => {
    test('gives the header and the rows', () => {
        expect(readableCsv('Name,Type\nCash,Bank')).toEqual({
            header: ['Name', 'Type'],
            rows: [['Cash', 'Bank']],
        })
    })

    test.each([
        ['Name;Type\nCash;Bank', 'Only comma-separated (CSV) files are supported.'],
        ['Name\tType\nCash\tBank', 'Only comma-separated (CSV) files are supported.'],
        ['Name,Type', 'The file needs a header row and at least one data row.'],
        [`Name\n${'a\n'.repeat(2001)}`, '2000'],
        [`Name\n${'é'.repeat(600_000)}`, '1 MB'],
    ])('says why it cannot use a file (%#)', (text, message) => {
        expect(readableCsv(text)).toContain(message)
    })
})
