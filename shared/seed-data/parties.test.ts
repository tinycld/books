import { describe, expect, test } from 'vitest'
import { nameKey } from '../name-keys'
import { recordCodeSchema } from '../record-code'
import { SEEDED_CONTACTS, SEEDED_CUSTOMERS, SEEDED_VENDORS } from './parties'

describe('the customers and vendors of the seed', () => {
    // A put of the seed gives the code, so a later run keeps it
    test.each([
        ['customers', SEEDED_CUSTOMERS],
        ['vendors', SEEDED_VENDORS],
    ])('%s have one key, one name and one code each', (_, parties) => {
        const unique = (values: string[]) => new Set(values).size === values.length
        expect(unique(parties.map(party => party.key))).toBe(true)
        expect(unique(parties.map(party => nameKey(party.display_name)))).toBe(true)
        expect(unique(parties.map(party => party.code))).toBe(true)
        for (const { code } of parties) expect(recordCodeSchema.parse(code)).toBe(code)
    })

    test('a sub-customer comes after its parent, which has none', () => {
        const top = new Set<string>()
        for (const { key, parent } of SEEDED_CUSTOMERS) {
            if (parent === undefined) top.add(key)
            else expect(top.has(parent), key).toBe(true)
        }
        expect(SEEDED_CUSTOMERS.some(customer => customer.parent !== undefined)).toBe(true)
    })

    test('each contact is of a customer or a vendor of the seed', () => {
        const customers = new Set(SEEDED_CUSTOMERS.map(party => party.key))
        const vendors = new Set(SEEDED_VENDORS.map(party => party.key))
        for (const contact of SEEDED_CONTACTS) {
            expect(
                'customer' in contact
                    ? customers.has(contact.customer)
                    : vendors.has(contact.vendor)
            ).toBe(true)
        }
    })
})
