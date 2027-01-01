import { describe, expect, test } from 'vitest'
import { codeBase, codeStem, recordCodeSchema } from './record-code'

const parsed = (code: string) => {
    const { data, error } = recordCodeSchema.safeParse(code)
    return data ?? error?.issues[0]?.message
}

const SHAPE =
    'A code is 2 to 15 capital letters, digits or dashes, and starts with a letter or digit.'

describe('a code', () => {
    test.each(['AR', 'ARD', 'ARD-2', '3M', 'A-', 'VERYLONGSINGLEW'])('%j is a code', code => {
        expect(parsed(code)).toBe(code)
    })

    // The last three get ASCII capitals from `toUpperCase`
    test.each([
        'A',
        '-AR',
        'A B',
        'VERYLONGSINGLEWX',
        'AR_D',
        'ÉA',
        'ß1',
        'ﬁx',
        'aı',
    ])('%j is no code', code => {
        expect(parsed(code)).toBe(SHAPE)
    })

    test('is trimmed and in capitals, and can be empty', () => {
        expect(parsed('  asp-1 ')).toBe('ASP-1')
        expect(parsed('   ')).toBe('')
    })

    test('is not NEW', () => {
        expect(parsed('new')).toBe('NEW cannot be a code.')
    })
})

describe('the base of a code that the server makes', () => {
    test.each([
        ['Aspen Ridge Dental', 'ARD'],
        ['Émile', 'EMILE'],
        ['李明', 'CUST'],
        ['X', 'CUST'],
        ['New', 'CUST'],
        ['Verylongsinglewordname', 'VERYLONGSINGLEW'],
    ])('of %j is %j', (name, base) => {
        expect(codeBase(name, 'CUST')).toBe(base)
    })

    // A long base loses its end to make room for a number, up to `-999`
    test('has the start that each of its numbers keeps', () => {
        expect(codeStem('VERYLONGSINGLEW')).toBe('VERYLONGSIN')
        expect(codeStem('ARD')).toBe('ARD')
    })
})
