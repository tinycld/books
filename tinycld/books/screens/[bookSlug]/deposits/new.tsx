import { useLocalSearchParams } from 'expo-router'
import { DepositScreen } from '../../../components/deposits/DepositScreen'

// A new deposit; `replacesId` corrects a posted deposit. `fresh` is a new key for each Post
// & new, so the next form mounts blank (and Deposit to takes the focus again); the key
// also follows `replacesId`.
export default function NewDepositRoute() {
    const params = useLocalSearchParams<{ replacesId?: string; fresh?: string }>()
    const key = [params.fresh, params.replacesId].join('|')
    return <DepositScreen key={key} id={null} replaces={params.replacesId} />
}
