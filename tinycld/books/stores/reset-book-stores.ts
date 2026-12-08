import { useAccountBoxStore } from './account-box-store'
import { useAccountsPanelStore } from './accounts-panel-store'
import { useAdjustmentSaveStore } from './adjustment-save-store'
import { useApplyCreditStore } from './apply-credit-store'
import { useAttachmentsStore } from './attachments-store'
import { useBankingUIStore } from './banking-ui-store'
import { useBinDialogStore, useBinFormStore } from './bin-dialog-store'
import { useCopyToBillStore } from './copy-to-bill-store'
import { useCustomerFormStore } from './customer-form-store'
import { useDepositSaveStore } from './deposit-save-store'
import { useDocumentBandStore } from './document-band-store'
import { useDocumentListStore } from './document-list-store'
import { useDocumentSaveStore } from './document-save-store'
import { useDocumentSendStore } from './document-send-store'
import { useEntriesUiStore } from './entries-ui-store'
import { useHistoryReadsStore } from './history-reads-store'
import { usePaymentSaveStore } from './payment-save-store'
import { useProductFormStore } from './product-form-store'
import { useReconcileStore } from './reconcile-store'
import { useRegisterStore } from './register-store'
import { useShortcutsDialogStore } from './shortcuts-dialog-store'
import { useStatementDeleteStore } from './statement-delete-store'
import { useStatementsStore } from './statements-store'
import { useTaxAgencyFormStore, useTaxesStore, useTaxRateFormStore } from './taxes-store'
import { useVendorFormStore } from './vendor-form-store'
import { useWriteOffStore } from './write-off-store'

type Store<T> = {
    getInitialState: () => T
    setState: (state: T, replace: true) => void
}

const resetOf =
    <T>(store: Store<T>) =>
    () =>
        store.setState(store.getInitialState(), true)

// The stores that hold ids of one book's records (a selection, a filter's party, an open
// dialog's row, a form's dirty record). A record id of the book left names nothing in the
// next one, so a book switch puts each back to its first state. route-key-store is keyed
// by book, and books-ui-store and book-store hold no record ids, so they stay.
const BOOK_SCOPED_RESETS = [
    resetOf(useDocumentListStore),
    resetOf(useRegisterStore),
    resetOf(useAccountsPanelStore),
    resetOf(useAccountBoxStore),
    resetOf(useEntriesUiStore),
    resetOf(useReconcileStore),
    resetOf(useStatementsStore),
    resetOf(useTaxesStore),
    resetOf(useTaxAgencyFormStore),
    resetOf(useTaxRateFormStore),
    resetOf(useBankingUIStore),
    resetOf(useApplyCreditStore),
    resetOf(useAttachmentsStore),
    resetOf(useBinDialogStore),
    resetOf(useBinFormStore),
    resetOf(useCopyToBillStore),
    resetOf(useDocumentSendStore),
    resetOf(useDocumentBandStore),
    resetOf(useStatementDeleteStore),
    resetOf(useWriteOffStore),
    resetOf(useHistoryReadsStore),
    resetOf(useAdjustmentSaveStore),
    resetOf(useDepositSaveStore),
    resetOf(useDocumentSaveStore),
    resetOf(usePaymentSaveStore),
    resetOf(useCustomerFormStore),
    resetOf(useProductFormStore),
    resetOf(useVendorFormStore),
    // Its draft holds account and saved report ids; a save after the switch would write
    // them into the next book's shortcuts.
    resetOf(useShortcutsDialogStore),
]

export function resetBookScopedStores(): void {
    for (const reset of BOOK_SCOPED_RESETS) reset()
}
