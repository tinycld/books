import { useLocalSearchParams } from 'expo-router'
import { DocumentScreen } from '../../../components/documents/DocumentScreen'
import { REFUND_RECEIPT_DOCUMENT } from '../../../components/documents/document-kinds'

// `customerId` prefills the customer; `fresh` is a new key for each New refund receipt, so a
// second new form mounts blank. `replacesId` edits a posted refund receipt, `copyId` starts
// from one. `salesReceiptId` starts a refund of a posted sales receipt (Refund),
// `creditMemoId` a payout of a posted credit memo (Refund credit); with `creditMemoId` the
// customer and the sales receipt are ignored (spec §3.3). `tab=pdf` opens the PDF view tab.
export default function NewRefundReceiptRoute() {
    const params = useLocalSearchParams<{
        customerId?: string
        fresh?: string
        replacesId?: string
        copyId?: string
        salesReceiptId?: string
        creditMemoId?: string
        tab?: string
    }>()
    const creditMemo = params.creditMemoId || undefined
    const isPayout = creditMemo !== undefined
    const salesReceipt = isPayout ? undefined : params.salesReceiptId
    const customer = isPayout ? undefined : params.customerId
    return (
        <DocumentScreen
            document={REFUND_RECEIPT_DOCUMENT}
            id={null}
            customer={customer}
            fresh={params.fresh}
            replaces={params.replacesId}
            copy={params.copyId}
            salesReceipt={salesReceipt}
            creditMemo={creditMemo}
            tab={params.tab}
        />
    )
}
