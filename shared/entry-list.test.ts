import { describe, expect, it } from 'vitest'
import { DEFAULT_LIST_FILTERS, entryListState, isListFiltered, searchOf } from './entry-list'

describe('searchOf', () => {
    it('is no search for a text of spaces alone', () => {
        expect(searchOf('   ')).toBeNull()
        expect(searchOf('')).toBeNull()
    })

    it('gives the words of a text, also of a short one', () => {
        expect(searchOf('  Rent  ')).toBe('Rent')
        expect(searchOf(' 7 ')).toBe('7')
    })

    it('is a search that finds nothing for signs alone', () => {
        expect(searchOf(' %_ ')).toBe('')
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
