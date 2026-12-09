import { useLocalSearchParams } from 'expo-router'
import { DocumentScreen } from '../../../components/documents/DocumentScreen'
import { SALES_RECEIPT_DOCUMENT } from '../../../components/documents/document-kinds'

// `customerId` prefills the customer; `fresh` is a new key for each New sales receipt, so a
// second new form mounts blank. `replacesId` edits a posted receipt, `copyId` starts from
// one. `tab=pdf` opens the PDF view tab.
export default function NewSalesReceiptRoute() {
    const params = useLocalSearchParams<{
        customerId?: string
        fresh?: string
        replacesId?: string
        copyId?: string
        tab?: string
    }>()
    return (
        <DocumentScreen
            document={SALES_RECEIPT_DOCUMENT}
            id={null}
            customer={params.customerId}
            fresh={params.fresh}
            replaces={params.replacesId}
            copy={params.copyId}
            tab={params.tab}
        />
    )
}
