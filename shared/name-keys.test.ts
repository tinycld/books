import { describe, expect, test } from 'vitest'
import { nameKey, sortName } from './name-keys'

describe('the key of a name', () => {
    // Each pair is one name
    test.each([
        ['case', 'Acme', 'ACME'],
        ['blanks at the ends', '  Acme  ', 'acme'],
        ['a letter that is not ASCII', 'Ärzte', 'ärzte'],
        ['composed and decomposed', '\u00C4rzte', 'A\u0308rzte'],
        ['the full fold', 'Straße', 'STRASSE'],
        // Unicode D145: NFD comes before the fold, and NFC after it
        ['marks in two orders', '\u01F0\u0323', 'J\u0323\u030C'],
        ['a mark that moves at NFD', '\u1FBC\u0308', '\u0391\u0308\u0399'],
        // Cherokee folds to capitals
        ['Cherokee', '\u13E3', '\uABB3'],
        ['Cherokee, the first letter', '\u13A0', '\uAB70'],
        ['Cherokee, the last letters', '\u13EF\u13F5', '\uABBF\u13FD'],
    ])('is the same for %s', (_, one, other) => {
        expect(nameKey(one)).toBe(nameKey(other))
    })

    test('is trimmed, folded and composed', () => {
        expect(nameKey('  A\u0308rzte  ')).toBe('\u00E4rzte')
    })

    test('keeps accents: two names', () => {
        expect(nameKey('Cafe')).not.toBe(nameKey('Café'))
    })
})

describe('the sort form of a name', () => {
    test.each([
        ['Émile Café', 'emile cafe'],
        ['ÉMILE', 'emile'],
        ['Straße', 'strasse'],
        ['Ångström', 'angstrom'],
        ['Back\\slash', 'back\\slash'],
        // The separators of a sort key are control characters, so a name has none
        ['tab\there\u001e\u001f', 'tabhere'],
        ['日本', '日本'],
    ])('of %j is %j', (name, sorted) => {
        expect(sortName(name)).toBe(sorted)
    })
})
