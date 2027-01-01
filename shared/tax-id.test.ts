import { describe, expect, test } from 'vitest'
import {
    dashTaxID,
    normalizeTaxID,
    TAX_ID_TYPE_KEYS,
    TAX_ID_TYPE_OPTIONS,
    TAX_ID_TYPES,
    taxIdDigits,
    taxIdLastFour,
} from './tax-id'

describe('tax IDs', () => {
    test('have two types, offered after Choose…', () => {
        expect(TAX_ID_TYPE_KEYS).toEqual(TAX_ID_TYPES.map(type => type.key))
        expect(TAX_ID_TYPE_OPTIONS).toEqual([
            { value: '', label: 'Choose…' },
            { value: 'ein', label: 'EIN (business)' },
            { value: 'ssn', label: 'SSN or ITIN (person)' },
        ])
    })

    test('lose each character that is not a digit', () => {
        expect(taxIdDigits('12-345 6789')).toBe('123456789')
    })

    test('are 9 digits, with or without blanks and dashes', () => {
        expect(normalizeTaxID('12 345-6789')).toBe('123456789')
        expect(normalizeTaxID('123 - 45 - 6789')).toBe('123456789')
    })

    test.each([
        '12345678',
        '1234567890',
        '12-34A6789',
        '123.456.789',
        '１２３４５６７８９',
    ])('%j is no tax ID', bad => {
        expect(normalizeTaxID(bad)).toBeNull()
    })

    test('are stored with the dashes of their type', () => {
        expect(dashTaxID('123456789', 'ein')).toBe('12-3456789')
        expect(dashTaxID('123456789', 'ssn')).toBe('123-45-6789')
    })

    test('show the last four digits', () => {
        expect(taxIdLastFour('123-45-6789')).toBe('•••6789')
        expect(taxIdLastFour('07-3418265')).toBe('•••8265')
        expect(taxIdLastFour('')).toBeNull()
    })
})
