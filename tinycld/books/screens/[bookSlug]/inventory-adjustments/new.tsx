import { useLocalSearchParams } from 'expo-router'
import { AdjustmentScreen } from '../../../components/inventory-adjustments/AdjustmentScreen'

// A new inventory adjustment; `productId` starts it with one line of that item, `copyId`
// from another adjustment, and `replacesId` is the correction of a posted one. `fresh` is a
// new key for each Post & new, so the next form mounts blank (and the Date takes the focus
// again); the key also follows the other params. A reader gets the no-access notice.
export default function NewInventoryAdjustmentRoute() {
    const params = useLocalSearchParams<{
        productId?: string
        copyId?: string
        replacesId?: string
        fresh?: string
    }>()
    const key = [params.fresh, params.productId, params.copyId, params.replacesId].join('|')
    return (
        <AdjustmentScreen
            key={key}
            product={params.productId}
            copy={params.copyId}
            replaces={params.replacesId}
        />
    )
}
