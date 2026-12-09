import { useLocalSearchParams } from 'expo-router'
import { VendorRefundScreen } from '../../../components/vendor-refunds/VendorRefundScreen'

// `vendorId` starts the form for that vendor, `creditId` (with `vendorId`) ticks that
// credit, `replacesId` corrects a posted refund. `fresh` is a new key for each Post & new, so
// the next form mounts blank; the key also follows the other params.
export default function NewVendorRefundRoute() {
    const params = useLocalSearchParams<{
        vendorId?: string
        creditId?: string
        replacesId?: string
        fresh?: string
    }>()
    const key = [params.fresh, params.vendorId, params.creditId, params.replacesId].join('|')
    return (
        <VendorRefundScreen
            key={key}
            id={null}
            vendor={params.vendorId}
            credit={params.creditId}
            replaces={params.replacesId}
        />
    )
}
