import { useOrgHref } from '@tinycld/core/lib/org-routes'
import { router, useFocusEffect, useNavigation, useRoute } from 'expo-router'
import {
    CommonActions,
    StackActions,
    type StackActionType,
    useNavigationState,
} from 'expo-router/react-navigation'
import { useCallback } from 'react'
import { useKindStack } from '../components/lists/kind-stack-context'
import {
    type BookOpenStep,
    type BookPopPlan,
    bookLandPlan,
    flattenStack,
    kindRouteBelowShowing,
    nestedStack,
    type PinnedTo,
    popPlan,
    rootRoutesAbove,
    type StackScreen,
} from '../lib/stack-screens'
import { useBook } from './useBook'

// The one reader of the Books stack (lib/stack-screens.ts). A screen of the Books root
// stack reads its own navigator's state as flat screens. A screen of a sales kind's child
// stack reads its child stack's state, after the screens below the kind route that
// DocumentKindLayout passes down (KindStackContext).
//
// The stack comes from useNavigationState, not navigation.getState(): during a render
// getState() still returns the state before the push that mounted this screen. `select`
// returns a primitive, so the selection is stable between renders.
export function useStackPosition<T extends string | number>(
    select: (state: { routes: readonly StackScreen[] }, key: string) => T
): T {
    const { key } = useRoute()
    const kindStack = useKindStack()
    return useNavigationState(state => {
        if (kindStack === null) return select({ routes: flattenStack(state) }, key)
        return select({ routes: nestedStack(kindStack.below, kindStack.kindRoute, state) }, key)
    })
}

// useStackPosition's selection read when it is called, in an event handler, where
// getState() is current: for a target known only then (a row of a list). A screen outside
// a stack has no state, so the selection gets no screens.
export function useStackPositionAtCall(): (
    select: (state: { routes: readonly StackScreen[] }, key: string) => number
) => number {
    const navigation = useNavigation()
    const { key } = useRoute()
    const kindStack = useKindStack()
    return select => {
        const state = navigation.getState()
        if (state === undefined) return select({ routes: [] }, key)
        if (kindStack === null) return select({ routes: flattenStack(state) }, key)
        return select({ routes: nestedStack(kindStack.below, kindStack.kindRoute, state) }, key)
    }
}

// Pops `count` flat screens (the count useStackPosition's selectors give). It reads the
// stack when it is called, in an event handler, where getState() is current.
export function usePopScreens(): (count: number) => void {
    const navigation = useNavigation()
    const { key } = useRoute()
    const kindStack = useKindStack()
    const isNested = kindStack !== null
    return count => {
        if (count <= 0) return
        const state = navigation.getState()
        if (state === undefined) return
        const ownIndex = state.routes.findIndex(route => route.key === key)
        const plan = popPlan(ownIndex, count, isNested)
        if (plan.kindRoute) {
            // A pop inside a child stack never removes its first route: the kind route
            // leaves the Books root stack, which is this child stack's parent, with every
            // root route between it and the target (a read view past copies of itself).
            const parent = navigation.getParent()
            const parentState = parent?.getState()
            if (parent === undefined || parentState === undefined) return
            parent.dispatch(StackActions.pop(rootRoutesAbove(parentState, key, count)))
            return
        }
        // A root route with a child stack holds several flat screens, but one pop of the
        // root stack removes all of them.
        const own = isNested ? plan.own : rootRoutesAbove(state, key, plan.own)
        if (own > 1) {
            router.dismiss(own)
            return
        }
        if (own === 1) router.back()
    }
}

// Pops this screen when the screen right below it in its stack is the route `name` (a
// screen opened from that route), and gives false when it is not, so the caller replaces
// the screen instead. It reads the stack when it is called, in an event handler. A screen
// outside a stack has no state, so nothing is below it.
export function usePopToScreenBelow(name: string): () => boolean {
    const navigation = useNavigation()
    return () => {
        const state = navigation.getState?.()
        if (state === undefined || state.routes[state.index - 1]?.name !== name) return false
        router.back()
        return true
    }
}

// Pops this screen when the root route right below it is the kind route `kindRoute` with
// the record `id` on top of its child stack (a record page this screen was opened from),
// and gives false when it is not, so the caller replaces the screen instead. It reads the
// stack when it is called, in an event handler. A screen outside a stack has no state.
export function usePopToRecordBelow(kindRoute: string): (id: string) => boolean {
    const navigation = useNavigation()
    const { key } = useRoute()
    return id => {
        const state = navigation.getState?.()
        if (state === undefined || kindRouteBelowShowing(state, key, kindRoute, id) < 0) {
            return false
        }
        router.back()
        return true
    }
}

// For a screen of a child stack (its root route is the focused route of the Books root
// stack): pops that root route when the root route right below it is `recordRoute` with
// any record on top (`<recordRoute>/[id]`, whatever its id), and gives false when it is
// not, so the caller leaves its own way. It reads the stack when it is called; a screen
// outside a nested stack has no parent state.
export function usePopToRecordPageBelow(recordRoute: string): () => boolean {
    const navigation = useNavigation()
    return () => {
        const state = navigation.getParent?.()?.getState()
        const own = state?.routes[state.index]
        if (state === undefined || own === undefined) return false
        if (kindRouteBelowShowing(state, own.key, recordRoute, null) < 0) return false
        router.back()
        return true
    }
}

// For the focused screen of the Books root stack (the caller's, while it is shown), opened
// over the kind route `kindRoute` with the record `oldId` on top of its child stack: removes
// the focused screen and puts the record `newId` in the place of `oldId` in that child
// stack, in one reset, so Back from `newId` goes where Back from `oldId` went (the kind's
// list). A router.replace here would push a second kind route over the first, with `oldId`
// still on top of it. Gives false, and changes nothing, when the screen below is not that
// record. It reads the stack when it is called; a screen outside a stack has no state.
export function useReplaceRecordBelow(
    kindRoute: string
): (oldId: string, newId: string) => boolean {
    const navigation = useNavigation()
    const { slug } = useBook()
    return (oldId, newId) => {
        const state = navigation.getState?.()
        if (state === undefined) return false
        const focused = state.routes[state.index]?.key ?? ''
        const below = kindRouteBelowShowing(state, focused, kindRoute, oldId)
        const route = state.routes[below]
        const child = route?.state
        if (route === undefined || child === undefined) return false
        // The record carries the book, as useLandOnRoute's route does: the kind's list reads
        // the open record from the URL, and without the book it reads none and keeps its keys.
        const params = { bookSlug: slug, id: newId }
        const record = { key: `[id]-${newId}`, name: '[id]', params }
        const childRoutes = [...child.routes.slice(0, -1), record]
        const kind = {
            ...route,
            state: { ...child, routes: childRoutes, index: childRoutes.length - 1 },
        }
        const routes = [...state.routes.slice(0, below), kind]
        navigation.dispatch(CommonActions.reset({ ...state, routes, index: below }))
        return true
    }
}

// Shows the route `name` in place of this screen: it pops back to that route when the
// stack already holds it, so the stack never holds two, and else replaces this screen
// with it. A stack action changes only this stack's history. It reads the stack when it
// is called. The function is stable, so it can be a focus effect.
//
// A route a Books stack action makes carries the book's slug in its params: core's useUrl
// reads the URL's dynamic segments from the focused route's params, which expo-router's own
// navigations fill and a stack action does not. Without it the URL loses its book.
export function useLandOnRoute(name: string): () => void {
    const navigation = useNavigation()
    const { key } = useRoute()
    const { slug } = useBook()
    return useCallback(() => {
        const state = navigation.getState()
        if (!state) return
        if (state.routes.some(route => route.name === name)) {
            navigation.dispatch(StackActions.popTo(name))
            return
        }
        // Pinned to this screen's own route, as useLandOnBook's replace is.
        navigation.dispatch({
            ...StackActions.replace(name, { bookSlug: slug }),
            source: key,
            target: state.key,
        })
    }, [navigation, name, key, slug])
}

// Replaces the current screen with `path` once it is known, from a focus effect. Since
// expo-router 58 a router call is queued and runs after the next effects, so a replace
// asked for here could land after the person had moved to another package and pull them
// back into Books (screens/index.tsx). Nothing here guards against that: the target is an
// href that only the router can resolve, and a URL read in this effect is always this
// screen's own. The window is one queued call, and the legacy route is only for old
// slug-less links.
export function useLandOnHref(path: string | null) {
    const orgHref = useOrgHref()
    const href = path ? orgHref(path) : null
    useFocusEffect(
        useCallback(() => {
            if (href) router.replace(href)
        }, [href])
    )
}

// The Books landing's move to the book `slug` (screens/index.tsx). It replaces the landing
// in Books' own outer stack with the book's root, which then lands on the dashboard
// ([bookSlug]/index.tsx). A stack action, not a router call: the router queues its calls
// and runs them in a transition, so a replace asked for while the landing was shown could
// run after the person had pressed into another package and pull them back into Books; a
// stack action changes only Books' own history.
//
// When the outer stack already holds that book below the landing (Books' home pressed from
// inside the book, or a second `/a/books` while the first was landing), it pops back to it
// instead, so the outer stack never holds two copies of one book, and then shows the book's
// dashboard in that book's own stack, as Books' home always did. Both moves are stack
// actions pinned to their routes, for the same reason as the replace.
export function useLandOnBook(slug: string | null) {
    const navigation = useNavigation()
    const { key } = useRoute()
    useFocusEffect(
        useCallback(() => {
            if (!slug) return
            const state = navigation.getState()
            if (!state) return
            const plan = bookLandPlan(state, slug)
            const pinned = { source: key, target: state.key }
            if (plan.kind === 'pop') {
                popToHeldBook(navigation.dispatch, plan, pinned, slug)
                return
            }
            // Pinned to the landing's own route: unpinned, a replace hits the route that
            // is focused when the router applies it, which may be a screen the person
            // opened while this move was pending.
            navigation.dispatch({
                ...StackActions.replace('[bookSlug]', { bookSlug: slug }),
                ...pinned,
            })
        }, [slug, navigation, key])
    )
}

// The pinned stack actions of a move into a copy of a book that Books' outer stack holds
// (lib/stack-screens.ts bookOpenSteps), sent in order. The caller runs `push-after-pop`.
export function dispatchOpenSteps(
    dispatch: (action: StackActionType | CommonActions.Action) => void,
    steps: BookOpenStep[],
    slug: string
) {
    for (const step of steps) {
        if (step.kind === 'pop') dispatch({ ...StackActions.pop(step.count), ...step.pinned })
        if (step.kind === 'dashboard') {
            const popTo = StackActions.popTo('dashboard', { bookSlug: slug })
            dispatch({ ...popTo, ...step.pinned })
        }
        if (step.kind === 'entry') {
            dispatch({ ...CommonActions.navigate({ name: step.name }), target: step.target })
        }
    }
}

// The pop half of a move to a book Books' outer stack already holds (lib/stack-screens.ts
// bookLandPlan), for the landing. `stack` pins the pop to the route it starts from. popTo
// then pops the book's own stack back to its dashboard, or puts the dashboard in place of
// the shown screen when that stack does not hold one.
export function popToHeldBook(
    dispatch: (action: StackActionType) => void,
    plan: BookPopPlan,
    stack: PinnedTo,
    slug: string
) {
    dispatch({ ...StackActions.pop(plan.count), ...stack })
    if (!plan.dashboard) return
    dispatch({ ...StackActions.popTo('dashboard', { bookSlug: slug }), ...plan.dashboard })
}
