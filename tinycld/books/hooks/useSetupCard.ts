import { router } from 'expo-router'
import { useBookHref } from './useBookHref'

export function useSetupCard() {
    const bookHref = useBookHref()
    return { open: () => router.push(bookHref('setup')) }
}
