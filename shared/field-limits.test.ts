import { describe, expect, test } from 'vitest'
import { brokenLimit } from './field-limits'

const fieldOf = (collection: Parameters<typeof brokenLimit>[0], record: Record<string, unknown>) =>
    brokenLimit(collection, record)?.field ?? null

describe('the limits of the fields', () => {
    test('an empty or absent value breaks no limit', () => {
        expect(fieldOf('settings', {})).toBeNull()
        expect(fieldOf('settings', { close_date: '', business_name: null })).toBeNull()
    })

    test.each([
        ['books', 'name', 120],
        ['settings', 'business_name', 200],
        ['settings', 'tax_id', 20],
        ['settings', 'address', 500],
        ['settings', 'phone', 40],
        ['settings', 'email', 200],
        ['settings', 'website', 200],
        ['settings', 'default_customer_message', 4000],
        ['close_overrides', 'reason', 500],
    ] as const)('%s.%s has at most %i characters', (collection, field, max) => {
        expect(fieldOf(collection, { [field]: 'é'.repeat(max) })).toBeNull()
        expect(fieldOf(collection, { [field]: 'é'.repeat(max + 1) })).toBe(field)
    })

    test('an account keeps the limits of its texts', () => {
        expect(fieldOf('accounts', { name: 'é'.repeat(200) })).toBeNull()
        expect(fieldOf('accounts', { name: 'é'.repeat(201) })).toBe('name')
        expect(fieldOf('accounts', { description: 'd'.repeat(1001) })).toBe('description')
        expect(fieldOf('accounts', { number: '1'.repeat(20) })).toBeNull()
        expect(fieldOf('accounts', { number: '1'.repeat(21) })).toBe('number')
    })

    test.each(['10 00', '#1', '1_0', '1é'])('an account number is not %j', number => {
        expect(fieldOf('accounts', { number })).toBe('number')
    })

    test('a reason has at least 3 characters', () => {
        expect(fieldOf('close_overrides', { reason: 'no' })).toBe('reason')
    })

    test('the fiscal year starts in a month', () => {
        expect(fieldOf('settings', { fiscal_year_start_month: 12 })).toBeNull()
        expect(fieldOf('settings', { fiscal_year_start_month: 0 })).toBe('fiscal_year_start_month')
        expect(fieldOf('settings', { fiscal_year_start_month: 13 })).toBe('fiscal_year_start_month')
    })

    test('a close date is a day', () => {
        expect(fieldOf('settings', { close_date: '2030-02-28' })).toBeNull()
        expect(fieldOf('settings', { close_date: '2030-02-30' })).toBe('close_date')
    })

    test('the threshold is not negative', () => {
        expect(fieldOf('settings', { threshold_1099: 0 })).toBeNull()
        expect(fieldOf('settings', { threshold_1099: -1 })).toBe('threshold_1099')
    })

    test('a prefix has letters, digits and hyphens', () => {
        expect(fieldOf('doc_sequences', { prefix: 'TR-' })).toBeNull()
        expect(fieldOf('doc_sequences', { prefix: 'a b' })).toBe('prefix')
        expect(fieldOf('doc_sequences', { prefix: 'x'.repeat(11) })).toBe('prefix')
    })

    test('a next number is from 1 to 999999999', () => {
        expect(fieldOf('doc_sequences', { next_number: 1 })).toBeNull()
        expect(fieldOf('doc_sequences', { next_number: 0 })).toBe('next_number')
        expect(fieldOf('doc_sequences', { next_number: 1_000_000_000 })).toBe('next_number')
    })
})
