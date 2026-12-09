import { useLocalSearchParams } from 'expo-router'
import { DocumentScreen } from '../../../components/documents/DocumentScreen'
import { CREDIT_MEMO_DOCUMENT } from '../../../components/documents/document-kinds'

// `customerId` prefills the customer; `fresh` is a new key for each New credit memo, so a
// second new form mounts blank. `replacesId` edits a posted credit memo, `copyId` starts
// from one, `invoiceId` starts from a posted invoice (Create credit memo). `tab=pdf` opens
// the PDF view tab.
export default function NewCreditMemoRoute() {
    const params = useLocalSearchParams<{
        customerId?: string
        fresh?: string
        replacesId?: string
        copyId?: string
        invoiceId?: string
        tab?: string
    }>()
    return (
        <DocumentScreen
            document={CREDIT_MEMO_DOCUMENT}
            id={null}
            customer={params.customerId}
            fresh={params.fresh}
            replaces={params.replacesId}
            copy={params.copyId}
            invoice={params.invoiceId}
            tab={params.tab}
        />
    )
}
