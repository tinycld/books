import { useLocalSearchParams } from 'expo-router'
import { DocumentScreen } from '../../../components/documents/DocumentScreen'
import { INVOICE_DOCUMENT } from '../../../components/documents/document-kinds'

// `customerId` prefills the customer; `fresh` is a new key for each New invoice, so a
// second new form mounts blank. `replacesId` edits a posted invoice, `copyId` starts from
// one, `estimateId` starts from an estimate (Convert to invoice). `tab=pdf` opens the PDF
// view tab.
export default function NewInvoiceRoute() {
    const params = useLocalSearchParams<{
        customerId?: string
        fresh?: string
        replacesId?: string
        copyId?: string
        estimateId?: string
        tab?: string
    }>()
    return (
        <DocumentScreen
            document={INVOICE_DOCUMENT}
            id={null}
            customer={params.customerId}
            fresh={params.fresh}
            replaces={params.replacesId}
            copy={params.copyId}
            estimate={params.estimateId}
            tab={params.tab}
        />
    )
}
