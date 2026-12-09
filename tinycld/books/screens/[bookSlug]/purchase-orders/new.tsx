import { useLocalSearchParams } from 'expo-router'
import { DocumentScreen } from '../../../components/documents/DocumentScreen'
import { PURCHASE_ORDER_DOCUMENT } from '../../../components/documents/document-kinds'

// `vendorId` prefills the vendor; `fresh` is a new key for each New purchase order, so a
// second new form mounts blank. `copyId` starts from an order (Copy on its read view).
// `tab=pdf` opens the PDF view tab. An order has no correction, so there is no `replacesId`.
export default function NewPurchaseOrderRoute() {
    const params = useLocalSearchParams<{
        vendorId?: string
        fresh?: string
        copyId?: string
        tab?: string
    }>()
    return (
        <DocumentScreen
            document={PURCHASE_ORDER_DOCUMENT}
            id={null}
            vendor={params.vendorId}
            fresh={params.fresh}
            copy={params.copyId}
            tab={params.tab}
        />
    )
}
