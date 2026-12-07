import { EmptyState } from '@tinycld/core/components/EmptyState'
import { View } from 'react-native'
import { useBookHref } from '../../hooks/useBookHref'

export function OpeningEmptyState({ isVisible }: { isVisible: boolean }) {
    const bookHref = useBookHref()
    if (!isVisible) return null
    return (
        <View testID="opening-empty" className="flex-1">
            <EmptyState
                message="No accounts to enter balances for"
                action={{ label: 'Go to Chart of Accounts', href: bookHref('accounts') }}
            />
        </View>
    )
}
