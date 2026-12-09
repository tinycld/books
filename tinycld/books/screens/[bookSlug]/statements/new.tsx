import { useLocalSearchParams } from 'expo-router'
import { CreateStatementsScreen } from '../../../components/statements/CreateStatementsScreen'

// `statements/new`, and `?customerId=<id>` from a customer's New transaction menu.
export default function NewStatementsScreen() {
    const { customerId } = useLocalSearchParams<{ customerId?: string }>()
    const only = customerId === '' ? undefined : customerId
    return <CreateStatementsScreen customer={only} />
}
