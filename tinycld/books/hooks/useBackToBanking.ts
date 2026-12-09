import { router } from 'expo-router'
import type { ReviewTab } from '../lib/bank-review'
import { useBookHref } from './useBookHref'

// Banking is the hub the import page was pushed from, so the way back pops to it, with the
// file's account selected when it is known, and the given tab of its panel.
export function useBackToBanking(connectionId: string | undefined, tab?: ReviewTab): () => void {
    const bookHref = useBookHref()
    const tabParam = tab ? `&tab=${tab}` : ''
    return () =>
        router.dismissTo(
            bookHref(connectionId ? `banking?connectionId=${connectionId}${tabParam}` : 'banking')
        )
}
