import { useLocalSearchParams } from 'expo-router'
import { PaymentScreen } from '../../../components/payments/PaymentScreen'

// `customerId` starts the form for that customer, `invoiceId` (with `customerId`) ticks that
// invoice, `replacesId` corrects a posted payment. `fresh` is a new key for each Post & new,
// so the next form mounts blank; the key also follows the other params.
export default function NewPaymentRoute() {
    const params = useLocalSearchParams<{
        customerId?: string
        invoiceId?: string
        replacesId?: string
        fresh?: string
    }>()
    const key = [params.fresh, params.customerId, params.invoiceId, params.replacesId].join('|')
    return (
        <PaymentScreen
            key={key}
            id={null}
            party={params.customerId}
            document={params.invoiceId}
            replaces={params.replacesId}
        />
    )
}
