import { useLocalSearchParams } from 'expo-router'
import { DocumentScreen } from '../../../components/documents/DocumentScreen'
import { ESTIMATE_DOCUMENT } from '../../../components/documents/document-kinds'

// `customerId` prefills the customer; `fresh` is a new key for each New estimate, so a
// second new form mounts blank. `copyId` starts from an estimate. `tab=pdf` opens the PDF
// view tab. An estimate has no correction, so there is no `replacesId`.
export default function NewEstimateRoute() {
    const params = useLocalSearchParams<{
        customerId?: string
        fresh?: string
        copyId?: string
        tab?: string
    }>()
    return (
        <DocumentScreen
            document={ESTIMATE_DOCUMENT}
            id={null}
            customer={params.customerId}
            fresh={params.fresh}
            copy={params.copyId}
            tab={params.tab}
        />
    )
}
