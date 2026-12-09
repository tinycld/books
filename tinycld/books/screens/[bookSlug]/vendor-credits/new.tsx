import { useLocalSearchParams } from 'expo-router'
import { DocumentScreen } from '../../../components/documents/DocumentScreen'
import { VENDOR_CREDIT_DOCUMENT } from '../../../components/documents/document-kinds'

// `vendorId` prefills the vendor; `fresh` is a new key for each New vendor credit, so a
// second new form mounts blank. `replacesId` edits a posted vendor credit, `copyId` starts
// from one. A vendor credit has no PDF view, so it reads no `tab`.
export default function NewVendorCreditRoute() {
    const params = useLocalSearchParams<{
        vendorId?: string
        fresh?: string
        replacesId?: string
        copyId?: string
    }>()
    return (
        <DocumentScreen
            document={VENDOR_CREDIT_DOCUMENT}
            id={null}
            vendor={params.vendorId}
            fresh={params.fresh}
            replaces={params.replacesId}
            copy={params.copyId}
        />
    )
}
