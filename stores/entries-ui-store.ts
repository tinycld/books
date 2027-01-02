// The filters of the list of the journal, and the dialog that stands over it
import { create } from '@tinycld/core/client/lib/store'
import { resetOnUserChange } from '@tinycld/core/client/lib/store-reset'
import { DEFAULT_LIST_FILTERS, type ListFilters } from '../shared/entry-list'

export interface EntryDialogTarget {
    kind: 'reverse' | 'void' | 'delete'
    entryId: string
}

interface EntriesUiState {
    /** The book of the filters: another book starts with its own */
    bookId: string
    filters: ListFilters
    dialog: EntryDialogTarget | null
    setFilters: (bookId: string, change: Partial<ListFilters>) => void
    clearFilters: () => void
    openDialog: (kind: EntryDialogTarget['kind'], entryId: string) => void
    /** With a target, only that dialog closes: the late result of one action does not close a newer dialog */
    closeDialog: (target?: EntryDialogTarget) => void
}

export const useEntriesUiStore = create<EntriesUiState>()(set => ({
    bookId: '',
    filters: DEFAULT_LIST_FILTERS,
    dialog: null,
    setFilters: (bookId, change) =>
        set(state => {
            const before = state.bookId === bookId ? state.filters : DEFAULT_LIST_FILTERS
            return { bookId, filters: { ...before, ...change } }
        }),
    clearFilters: () => set({ filters: DEFAULT_LIST_FILTERS }),
    openDialog: (kind, entryId) => set({ dialog: { kind, entryId } }),
    closeDialog: target =>
        set(state => {
            const isOther =
                target !== undefined &&
                (state.dialog?.kind !== target.kind || state.dialog.entryId !== target.entryId)
            return isOther ? state : { dialog: null }
        }),
}))

resetOnUserChange(useEntriesUiStore)
