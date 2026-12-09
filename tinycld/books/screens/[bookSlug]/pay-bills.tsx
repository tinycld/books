import { useLocalSearchParams } from 'expo-router'
import { PayBillsScreen } from '../../components/pay-bills/PayBillsScreen'

// `vendorId` sets the Vendor filter, `billId` pays that bill and filters to its vendor,
// `replacesId` names the bill payment a correction replaces. The key follows the params, so
// another set mounts a fresh screen.
export default function PayBillsRoute() {
    const params = useLocalSearchParams<{
        vendorId?: string
        billId?: string
        replacesId?: string
    }>()
    const key = [params.vendorId, params.billId, params.replacesId].join('|')
    return (
        <PayBillsScreen
            key={key}
            vendor={params.vendorId}
            bill={params.billId}
            replaces={params.replacesId}
        />
    )
}
