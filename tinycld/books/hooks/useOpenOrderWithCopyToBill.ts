import { router } from 'expo-router'
import { type DocumentListRow, listDocumentHref } from '../lib/document-list'
import { useCopyToBillStore } from '../stores/copy-to-bill-store'
import { useBookHref } from './useBookHref'

/**
 * The Copy to bill row action of a purchase order's row, on the Purchase orders and All
 * purchases lists and the vendor page (purchase order spec §3.9): it pushes the order's read
 * view, so Back returns to the list, and asks for its Copy to bill dialog there
 * (`useCopyToBillStore.openOnRead`); the read view takes the request as the dialog's owner
 * once it has the focus, as its own Copy to bill (B) opens it.
 */
export function useOpenOrderWithCopyToBill(): (row: DocumentListRow) => void {
    const bookHref = useBookHref()
    return row => {
        useCopyToBillStore.getState().openOnRead(row.id)
        router.push(bookHref(listDocumentHref(row.kind, row.key)))
    }
}
