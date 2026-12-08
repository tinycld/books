import { describe, expect, it } from 'vitest'
import { useDocumentListStore } from '~/tinycld/books/stores/document-list-store'
import { useRegisterStore } from '~/tinycld/books/stores/register-store'
import { resetBookScopedStores } from '~/tinycld/books/stores/reset-book-stores'
import { useShortcutsDialogStore } from '~/tinycld/books/stores/shortcuts-dialog-store'

describe('resetBookScopedStores', () => {
    it('empties the stores that hold record ids', () => {
        useDocumentListStore.getState().setParty('invoices', 'cust1')
        useRegisterStore.getState().openEntry('acct1', 'entry1')
        useShortcutsDialogStore.getState().open([{ kind: 'register', ref: 'acct1' }])
        resetBookScopedStores()
        expect(useDocumentListStore.getState()).toEqual(useDocumentListStore.getInitialState())
        expect(useRegisterStore.getState()).toEqual(useRegisterStore.getInitialState())
        expect(useShortcutsDialogStore.getState().draft).toBeNull()
    })
})
