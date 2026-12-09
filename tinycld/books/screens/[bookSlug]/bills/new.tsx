import { useLocalSearchParams } from 'expo-router'
import { DocumentScreen } from '../../../components/documents/DocumentScreen'
import { BILL_DOCUMENT } from '../../../components/documents/document-kinds'

// `vendorId` prefills the vendor; `fresh` is a new key for each New bill, so a second new
// form mounts blank. `replacesId` edits a posted bill, `copyId` starts from one. A bill has
// no PDF view, so it reads no `tab`. `purchaseOrderId` starts from an order (Copy to bill).
export default function NewBillRoute() {
    const params = useLocalSearchParams<{
        vendorId?: string
        fresh?: string
        replacesId?: string
        copyId?: string
        purchaseOrderId?: string
    }>()
    return (
        <DocumentScreen
            document={BILL_DOCUMENT}
            id={null}
            vendor={params.vendorId}
            fresh={params.fresh}
            replaces={params.replacesId}
            copy={params.copyId}
            purchaseOrder={params.purchaseOrderId}
        />
    )
}
