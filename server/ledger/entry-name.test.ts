import { describe, expect, test } from 'vitest'
import schema from '../../schema'
import { entryLabel, entryName, entryNouns } from './entry-name'

const docTypes = () => {
    const field = schema.compiled.collections.journal_entries?.fields.doc_type
    return field?.type === 'enum' ? field.values : []
}

describe('the words of an entry', () => {
    test('each document type of an entry has its own nouns', () => {
        const nouns = docTypes().map(docType => entryNouns(docType).noun)
        expect(docTypes()).not.toEqual([])
        expect(new Set(nouns).size).toBe(docTypes().length)
    })

    test('a refusal names an entry by its number, and with none by "this"', () => {
        expect(entryName({ doc_type: 'journal', number: '12' })).toBe('Journal entry 12')
        expect(entryName({ doc_type: 'transfer', number: '3' })).toBe('Transfer 3')
        expect(entryName({ doc_type: 'journal', number: null })).toBe('This journal entry')
        expect(entryName({ doc_type: 'bill', number: '' })).toBe('This bill')
    })

    test('the log names a draft by its day', () => {
        const draft = { doc_type: 'journal', number: null, date: '2030-05-10' }
        expect(entryLabel(draft)).toBe('Draft journal entry 2030-05-10')
        expect(entryLabel({ ...draft, number: '12' })).toBe('Journal entry 12')
        expect(entryLabel({ ...draft, doc_type: 'write_off' })).toBe('Write-off 2030-05-10')
    })
})
