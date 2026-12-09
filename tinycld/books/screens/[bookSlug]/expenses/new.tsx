import { useLocalSearchParams } from 'expo-router'
import { DocumentScreen } from '../../../components/documents/DocumentScreen'
import { EXPENSE_DOCUMENT } from '../../../components/documents/document-kinds'

// `vendorId` prefills the vendor; `fresh` is a new key for each New expense, so a second
// new form mounts blank. `replacesId` edits a posted expense, `copyId` starts from one. An
// expense has no PDF view, so it reads no `tab`.
export default function NewExpenseRoute() {
    const params = useLocalSearchParams<{
        vendorId?: string
        fresh?: string
        replacesId?: string
        copyId?: string
    }>()
    return (
        <DocumentScreen
            document={EXPENSE_DOCUMENT}
            id={null}
            vendor={params.vendorId}
            fresh={params.fresh}
            replaces={params.replacesId}
            copy={params.copyId}
        />
    )
}
