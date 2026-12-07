import { type UrlParams, urlFromState, useUrl } from '@tinycld/core/lib/use-url'
import { router, useNavigation, useNavigationContainerRef } from 'expo-router'
import { bookRelativePath } from '../lib/book-routes'
import {
    navigationModeFor,
    newRecordPath,
    openRecordFromPath,
    type RecordRoute,
    recordKeyFromPath,
    recordPath,
} from '../lib/record-route'
import { useRecordIdForKey } from '../stores/route-key-store'
import { useBookHref, useBookPathname } from './useBookHref'

const NO_CARRIED_PARAMS: readonly string[] = []

// The list's own search params (`carried`) that the URL holds now, as text. The list is
// drawn by the kind's layout, so the URL is the list's or the open record's.
function carriedParams(params: UrlParams, carried: readonly string[]): Record<string, string> {
    const kept: Record<string, string> = {}
    for (const name of carried) {
        const value = params[name]
        const text = Array.isArray(value) ? value[0] : value
        if (text) kept[name] = text
    }
    return kept
}

// `keyOf` turns a record id into its URL key (a code); the open record is still matched
// by id (record-route.ts reads a key back through the route-key store). `carried` names
// the list's search params (the Products and services list's `low`) that every route of
// the kind's stack keeps, so opening and closing a record leaves the list as it was.
export function useRecordNavigation(
    listPath: string,
    keyOf: (id: string) => string = id => id,
    carried: readonly string[] = NO_CARRIED_PARAMS
) {
    const bookHref = useBookHref()
    const pathname = useBookPathname()
    const { params } = useUrl()
    const current = openRecordFromPath(listPath, pathname)
    const mode = navigationModeFor(current)
    const kept = carriedParams(params, carried)

    const go = (route: RecordRoute) => {
        const href = bookHref(route.path, { ...kept, ...route.params })
        if (mode === 'replace') router.replace(href)
        else router.push(href)
    }

    const isOpen = (id: string) => current.kind === 'id' && current.id === id

    return {
        // Pressing the open record's row again (drawn as selected on the panel) keeps the form,
        // its scroll and its unsaved edits, instead of replacing the route with itself.
        open: (id: string) => {
            if (isOpen(id)) return
            go(recordPath(listPath, keyOf(id)))
        },
        // Opens the record with search params (a page's `tab`). The open record keeps its
        // route for the same reason as `open`; the caller selects its tab.
        openWith: (id: string, params: Record<string, string>) => {
            if (isOpen(id)) return
            go(recordPath(listPath, keyOf(id), params))
        },
        openNew: (params?: Record<string, string>) => go(newRecordPath(listPath, params)),
        // Dismisses to the list even after a deep link with no history to go back through.
        leave: () => router.dismissTo(bookHref(listPath, kept)),
    }
}

/**
 * Asks, when called, whether the user still sees record `id`: the screen that calls
 * this hook is focused and the URL names that record. Read at the call, not from the
 * last render, because an answer that arrives later (a delete's) must not act on a
 * screen the user has left meanwhile.
 */
export function useIsShowingRecord(listPath: string) {
    const navigation = useNavigation()
    const container = useNavigationContainerRef()
    return (id: string) => {
        if (!container.isReady() || !navigation.isFocused()) return false
        const shown = bookRelativePath(urlFromState(container.getRootState()).pathname)
        const open = openRecordFromPath(listPath, shown)
        return open.kind === 'id' && open.id === id
    }
}

/**
 * Asks, when called, whether the user still sees the new record form under `listPath`:
 * the screen that calls this hook is focused and the URL is `<listPath>/new`. Read at
 * the call, for the same reason as `useIsShowingRecord`.
 */
export function useIsShowingNewRecord(listPath: string) {
    const navigation = useNavigation()
    const container = useNavigationContainerRef()
    return () => {
        if (!container.isReady() || !navigation.isFocused()) return false
        const shown = bookRelativePath(urlFromState(container.getRootState()).pathname)
        const open = openRecordFromPath(listPath, shown)
        return open.kind === 'new'
    }
}

// The record the URL opens under `listPath`; `openId` is its id, or '' when none or new.
export function useOpenRecord(listPath: string) {
    const pathname = useBookPathname()
    const open = openRecordFromPath(listPath, pathname)
    const { key, screenName } = recordKeyFromPath(listPath, pathname)
    // Live, so the list marks the open record once its route read the id behind the key.
    const openId = useRecordIdForKey(screenName, key)
    return { open, openId: open.kind === 'id' ? openId : '' }
}
