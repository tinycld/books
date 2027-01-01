// Which account panel and which delete dialog of the chart are open
import { create } from '@tinycld/core/client/lib/store'
import { resetOnUserChange } from '@tinycld/core/client/lib/store-reset'

export type PanelTarget = { mode: 'new'; parentId: string } | { mode: 'edit'; id: string }

interface AccountsUiState {
    target: PanelTarget | null
    /** Each open has its own number, so a panel that opens again has a fresh form */
    seq: number
    deleteId: string | null
    openNew: (parentId?: string) => void
    openEdit: (id: string) => void
    close: () => void
    askDelete: (id: string | null) => void
}

export const useAccountsUiStore = create<AccountsUiState>()(set => ({
    target: null,
    seq: 0,
    deleteId: null,
    openNew: (parentId = '') =>
        set(state => ({ target: { mode: 'new', parentId }, seq: state.seq + 1 })),
    openEdit: id => set(state => ({ target: { mode: 'edit', id }, seq: state.seq + 1 })),
    close: () => set({ target: null }),
    askDelete: deleteId => set({ deleteId }),
}))

resetOnUserChange(useAccountsUiStore)
