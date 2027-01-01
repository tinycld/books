import { describe, expect, test } from 'vitest'
import { accountFormSchema, accountFormValues, accountWrite } from './account-schema'

const valid = {
    name: 'Cash',
    number: '',
    type: 'bank',
    detail_type: 'checking',
    parent: '',
    description: '',
}

function errorFields(overrides: Partial<Record<keyof typeof valid, string>>) {
    const result = accountFormSchema.safeParse({ ...valid, ...overrides })
    if (result.success) return []
    return result.error.issues.map(issue => String(issue.path[0]))
}

describe('accountFormSchema', () => {
    test('accepts a complete account, and one below a parent', () => {
        expect(errorFields({})).toEqual([])
        expect(errorFields({ parent: 'abc' })).toEqual([])
    })

    test('a name is required, of 200 characters at most', () => {
        expect(errorFields({ name: ' ' })).toContain('name')
        expect(errorFields({ name: 'n'.repeat(200) })).toEqual([])
        expect(errorFields({ name: 'n'.repeat(201) })).toContain('name')
    })

    test.each(['1000', '1000.10', 'A-1', ''])('accepts the number %j', number => {
        expect(errorFields({ number })).toEqual([])
    })

    test.each(['10 00', '#1', '1'.repeat(21)])('refuses the number %j', number => {
        expect(errorFields({ number })).toContain('number')
    })

    test('requires a type and a detail type that belong together', () => {
        expect(errorFields({ type: '', detail_type: '' })).toContain('type')
        expect(errorFields({ detail_type: '' })).toEqual(['detail_type'])
        expect(errorFields({ detail_type: 'accounts_payable' })).toEqual(['detail_type'])
        expect(errorFields({ type: 'foo', detail_type: 'x' })).toContain('type')
    })

    test('a description has 1000 characters at most', () => {
        expect(errorFields({ description: 'd'.repeat(1000) })).toEqual([])
        expect(errorFields({ description: 'd'.repeat(1001) })).toContain('description')
    })
})

describe('the values of the form and the columns of the row', () => {
    test('a row with no number and no parent gives empty texts', () => {
        const row = { ...valid, number: null, parent: null, description: null }
        expect(accountFormValues(row)).toEqual(valid)
    })

    test('an empty number and parent are written as null, and only the given keys', () => {
        expect(accountWrite({ number: '', parent: '' })).toEqual({ number: null, parent: null })
        expect(accountWrite({ name: 'Cash' })).toEqual({ name: 'Cash' })
    })
})
