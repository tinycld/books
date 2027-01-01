import { describe, expect, test } from 'vitest'
import { isAddress, isEmail, isWebsite } from './party-fields'

const address = {
    line1: '1450 Waterfront Avenue',
    line2: 'Suite 300',
    city: 'Seattle',
    region: 'WA',
    postal_code: '98101',
    country: 'US',
}
const full = (text: string) => Object.fromEntries(Object.keys(address).map(part => [part, text]))

describe('an address', () => {
    test('has six texts', () => {
        expect(isAddress(address)).toBe(true)
        expect(isAddress(full(''))).toBe(true)
    })

    // 200 characters, not bytes and not units of UTF-16
    test('has at most 200 characters in each part', () => {
        expect(isAddress(full('😀'.repeat(200)))).toBe(true)
        expect(isAddress({ ...address, city: '😀'.repeat(201) })).toBe(false)
    })

    test.each([
        ['a seventh key', { ...address, county: 'King' }],
        ['a number', { ...address, postal_code: 98101 }],
        ['a part less', { line1: 'x' }],
        ['a list', []],
        ['a text', 'Seattle'],
    ])('is not %s', (_, value) => {
        expect(isAddress(value)).toBe(false)
    })
})

describe('an email address', () => {
    test.each(['ada@example.com', 'a.b+c@mail.example.co'])('%j is one', value => {
        expect(isEmail(value)).toBe(true)
    })

    test.each(['x', 'ada@', '@example.com', 'a b@example.com'])('%j is none', value => {
        expect(isEmail(value)).toBe(false)
    })
})

describe('a web address', () => {
    // The old app took an address with no scheme
    test.each([
        'example.com',
        'www.example.com/a?b=1',
        'http://example.com',
        'https://sub.example.co.uk/x',
    ])('%j is one', value => {
        expect(isWebsite(value)).toBe(true)
    })

    test.each([
        'not a url',
        'x',
        'javascript:alert(1)',
        'https://',
        'ftp://example.com',
    ])('%j is none', value => {
        expect(isWebsite(value)).toBe(false)
    })
})
