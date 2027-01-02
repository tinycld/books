// The filters of the list of the journal and what the list shows for them
import type { RangePreset } from './register'
import { searchTextOf } from './search-text'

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

/** The text for the search of the server. Null with no search; empty for a text that finds nothing */
export function searchOf(typed: string): string | null {
    return typed.trim() === '' ? null : searchTextOf(typed)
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
