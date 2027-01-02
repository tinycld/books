// Which entry the drawer of a register shows
import { create } from '@tinycld/core/client/lib/store'
import { resetOnUserChange } from '@tinycld/core/client/lib/store-reset'

interface RegisterEntry {
    accountId: string
    entryId: string
}

interface RegisterUiState {
    selected: RegisterEntry | null
    /** The entry that the list keeps in view when it changes between table and cards. A close keeps it */
    anchor: RegisterEntry | null
    openEntry: (accountId: string, entryId: string) => void
    close: () => void
    reset: () => void
}

export const useRegisterStore = create<RegisterUiState>()(set => ({
    selected: null,
    anchor: null,
    openEntry: (accountId, entryId) =>
        set({ selected: { accountId, entryId }, anchor: { accountId, entryId } }),
    close: () => set({ selected: null }),
    reset: () => set({ selected: null, anchor: null }),
}))

resetOnUserChange(useRegisterStore)
