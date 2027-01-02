import { describe, expect, it } from 'vitest'
import { DEFAULT_LIST_FILTERS, entryListState, isListFiltered, searchOf } from './entry-list'

describe('searchOf', () => {
    it('finds nothing for a text of spaces alone', () => {
        expect(searchOf('   ')).toBeNull()
        expect(searchOf('')).toBeNull()
    })

    it('trims the text and gives the server a text of 3 characters or more', () => {
        expect(searchOf('  Rent  ')).toEqual({ kind: 'text', text: 'Rent' })
        expect(searchOf('50%')).toEqual({ kind: 'text', text: '50%' })
        expect(searchOf('a_b')).toEqual({ kind: 'text', text: 'a_b' })
    })

    it('reads a shorter text as a number, which the server search cannot find', () => {
        expect(searchOf('12')).toEqual({ kind: 'number', text: '12' })
        expect(searchOf(' 7 ')).toEqual({ kind: 'number', text: '7' })
    })

    it('cuts a long text at 256 bytes, between two characters', () => {
        const found = searchOf('é'.repeat(200))
        expect(found).toEqual({ kind: 'text', text: 'é'.repeat(128) })
    })
})

describe('isListFiltered', () => {
    it('is false for the filters at the start', () => {
        expect(isListFiltered(DEFAULT_LIST_FILTERS)).toBe(false)
        expect(isListFiltered({ ...DEFAULT_LIST_FILTERS, search: '  ' })).toBe(false)
    })

    it('is true for each filter that narrows or changes the list', () => {
        expect(isListFiltered({ ...DEFAULT_LIST_FILTERS, status: 'draft' })).toBe(true)
        expect(isListFiltered({ ...DEFAULT_LIST_FILTERS, search: 'x' })).toBe(true)
        expect(isListFiltered({ ...DEFAULT_LIST_FILTERS, range: 'all-dates' })).toBe(true)
    })
})

describe('entryListState', () => {
    const base = { isReady: true, isError: false, hasRows: true, isFiltered: false }

    it('is error when the query failed, also with rows', () => {
        expect(entryListState({ ...base, isError: true })).toBe('error')
    })

    it('is loading while not ready', () => {
        expect(entryListState({ ...base, isReady: false, hasRows: false })).toBe('loading')
    })

    it('keeps the rows on screen while a new text is on its way', () => {
        expect(entryListState({ ...base, isReady: false })).toBe('ready')
    })

    it('tells an empty book from filters that match nothing', () => {
        expect(entryListState(base)).toBe('ready')
        expect(entryListState({ ...base, hasRows: false })).toBe('empty')
        expect(entryListState({ ...base, hasRows: false, isFiltered: true })).toBe('no-match')
    })
})
