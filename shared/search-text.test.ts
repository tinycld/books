import { describe, expect, it } from 'vitest'
import { searchTextOf } from './search-text'

describe('searchTextOf', () => {
    it('makes each run of letters and digits a term', () => {
        expect(searchTextOf('  Rent  for May ')).toBe('Rent for May')
        expect(searchTextOf('carol@example.com')).toBe('carol example com')
        expect(searchTextOf('"-acme" 50%')).toBe('acme 50')
    })

    it('splits a number at its hyphen and keeps its zeros and its case', () => {
        expect(searchTextOf('TR-5')).toBe('TR 5')
        expect(searchTextOf('je-2027-007')).toBe('je 2027 007')
    })

    it('gives an empty text for signs alone', () => {
        expect(searchTextOf(' @ - " % _ ')).toBe('')
        expect(searchTextOf('')).toBe('')
    })

    it('keeps an accent with its letter', () => {
        expect(searchTextOf('Zoe\u0308 Ångström')).toBe('Zoe\u0308 Ångström')
    })

    it('sends at most 16 terms and 256 bytes, cut between two characters', () => {
        const words = Array.from({ length: 20 }, (_, at) => `w${at}`)
        expect(searchTextOf(words.join(' '))).toBe(words.slice(0, 16).join(' '))
        expect(searchTextOf('é'.repeat(300))).toBe('é'.repeat(128))
        const word = 'a'.repeat(100)
        expect(searchTextOf(`${word} ${word} ${word}`)).toBe(`${word} ${word}`)
    })
})
