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

describe('the limits of the masters', () => {
    test.each([
        ['customers', 'display_name', 200],
        ['customers', 'company', 200],
        ['customers', 'first_name', 100],
        ['customers', 'last_name', 100],
        ['customers', 'phone', 40],
        ['customers', 'mobile', 40],
        ['customers', 'notes', 5000],
        ['customers', 'code', 15],
        ['customers', 'exemption_number', 100],
        ['vendors', 'display_name', 200],
        ['vendors', 'company', 200],
        ['vendors', 'first_name', 100],
        ['vendors', 'last_name', 100],
        ['vendors', 'phone', 40],
        ['vendors', 'mobile', 40],
        ['vendors', 'notes', 5000],
        ['vendors', 'code', 15],
        ['vendors', 'account_number', 100],
        ['vendors', 'legal_name', 200],
        ['vendors', 'tax_id', 11],
        ['party_contacts', 'name', 200],
        ['party_contacts', 'role', 100],
        ['party_contacts', 'phone', 40],
        ['party_contacts', 'email', 200],
        ['customers', 'email', 200],
        ['customers', 'website', 200],
        ['vendors', 'email', 200],
        ['vendors', 'website', 200],
        ['products', 'name', 200],
        ['products', 'code', 15],
        ['products', 'vendor_part_no', 100],
        ['products', 'sales_description', 4000],
        ['products', 'purchase_description', 4000],
        ['tax_agencies', 'name', 200],
        ['tax_rates', 'name', 200],
    ] as const)('%s.%s has at most %i characters', (collection, field, max) => {
        expect(fieldOf(collection, { [field]: 'é'.repeat(max) })).toBeNull()
        expect(fieldOf(collection, { [field]: 'é'.repeat(max + 1) })).toBe(field)
    })

    test.each([
        ['products', 'price', 0, Number.MAX_SAFE_INTEGER],
        ['products', 'cost', 0, Number.MAX_SAFE_INTEGER],
        ['products', 'opening_value', 0, Number.MAX_SAFE_INTEGER],
        ['products', 'reorder_point', 0, 1_000_000],
        ['products', 'opening_quantity', 0, 1_000_000],
        ['bundle_items', 'quantity', 0.01, 1_000_000],
        ['bundle_items', 'position', 0, Number.MAX_SAFE_INTEGER],
        ['tax_rates', 'rate_ppm', 0, 1_000_000],
        ['tax_rate_components', 'position', 0, Number.MAX_SAFE_INTEGER],
    ] as const)('%s.%s is from %d to %d', (collection, field, min, max) => {
        expect(fieldOf(collection, { [field]: min })).toBeNull()
        expect(fieldOf(collection, { [field]: max })).toBeNull()
        expect(fieldOf(collection, { [field]: min > 0 ? 0 : -1 })).toBe(field)
        if (max < Number.MAX_SAFE_INTEGER) {
            expect(fieldOf(collection, { [field]: max + 1 })).toBe(field)
        }
    })

    test('the day of the opening stock is a day', () => {
        expect(fieldOf('products', { opening_date: '2030-02-28' })).toBeNull()
        expect(fieldOf('products', { opening_date: '2030-02-30' })).toBe('opening_date')
    })
})
