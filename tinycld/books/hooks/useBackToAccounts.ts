import { router } from 'expo-router'
import { useBookHref } from './useBookHref'

// The import was opened from the Chart of Accounts, which is still in the stack. Popping to
// it before replacing keeps one copy of that screen; pushing would mount a second one.
export function useBackToAccounts() {
    const bookHref = useBookHref()
    return () => {
        if (router.canGoBack()) router.back()
        router.replace(bookHref('accounts'))
    }
}
