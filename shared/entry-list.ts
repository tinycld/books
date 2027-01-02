// The filters of the list of the journal and what the list shows for them
import type { RangePreset } from './register'

export type ListStatus = 'all' | 'draft' | 'posted' | 'void'
export type ListRange = RangePreset | 'all-dates'

export interface ListFilters {
    status: ListStatus
    search: string
    range: ListRange
}

export const DEFAULT_LIST_FILTERS: ListFilters = {
    status: 'all',
    search: '',
    range: 'this-fiscal-year',
}

// The trigram index of the server finds nothing for a shorter text
const LEAST_SEARCHED = 3
// The most bytes of a search text of Ferrobase
const MOST_BYTES = 256

function cutToBytes(text: string) {
    const encoder = new TextEncoder()
    let cut = ''
    let bytes = 0
    for (const character of text) {
        bytes += encoder.encode(character).length
        if (bytes > MOST_BYTES) break
        cut += character
    }
    return cut
}

export type EntrySearch = { kind: 'text' | 'number'; text: string }

/** A short text can only name an entry: it is read as the whole number */
export function searchOf(typed: string): EntrySearch | null {
    const text = cutToBytes(typed.replaceAll('\u0000', '').trim())
    if (text === '') return null
    return { kind: [...text].length < LEAST_SEARCHED ? 'number' : 'text', text }
}

export function isListFiltered({ status, search, range }: ListFilters) {
    return (
        status !== DEFAULT_LIST_FILTERS.status ||
        range !== DEFAULT_LIST_FILTERS.range ||
        search.trim() !== ''
    )
}

export type EntryListState = 'loading' | 'error' | 'empty' | 'no-match' | 'ready'

export function entryListState(input: {
    isReady: boolean
    isError: boolean
    hasRows: boolean
    isFiltered: boolean
}): EntryListState {
    if (input.isError) return 'error'
    if (input.hasRows) return 'ready'
    if (!input.isReady) return 'loading'
    return input.isFiltered ? 'no-match' : 'empty'
}
