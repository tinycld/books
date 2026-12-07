import { router } from 'expo-router'
import type { NewAction } from '../lib/new-actions'
import { newMenuForAccess } from '../lib/shell-nav'
import { useBookHref } from './useBookHref'
import { useBooksAccess } from './useBooksAccess'

export function useNewMenu(actions?: readonly NewAction[]) {
    const access = useBooksAccess()
    const bookHref = useBookHref()
    const columns = newMenuForAccess(access, actions)

    return {
        isVisible: columns.length > 0,
        columns,
        open: (action: NewAction) => router.push(bookHref(action.href)),
    }
}
