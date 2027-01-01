import { describe, expect, it } from 'vitest'
import { idPrefix } from './id-prefix'

const ALPHABET = /^[0-7][0-9A-HJKMNP-TV-Z]{21}$/

describe('idPrefix', () => {
    // `newId()` of one server runtime adds one to the last id in the same millisecond
    it('differs for two ids that the server makes in one millisecond', () => {
        const first = idPrefix('01J9ZQ3K5M7NPQRSTVWXYZ0123')
        const second = idPrefix('01J9ZQ3K5M7NPQRSTVWXYZ0124')
        expect(first).toMatch(ALPHABET)
        expect(second).not.toBe(first)
    })

    it('keeps the time of the id, so that the ids sort by their time', () => {
        expect(idPrefix('01J9ZQ3K5M7NPQRSTVWXYZ0123').slice(0, 10)).toBe('01J9ZQ3K5M')
    })
})
