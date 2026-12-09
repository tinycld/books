// The Books stack as one flat list of screens (sales-lists checkpoint 2). Each sales kind
// route (`invoices`, `estimates`, …) has a `_layout.tsx`, so the Books root stack holds one
// route per kind and the kind's `index`, `new` and `[id]` screens are routes of its child
// stack. Every reader of the stack works on flat screens whose names join the root route
// and the child route with a slash (`invoices/[id]`): the names the root routes had before
// the kind routes had a layout, which `popDepth`, `backTarget` and `isReadOnlyRoute` match.
// Pure, so each rule is unit-tested; hooks/useStackScreens.ts reads the live state.

import { recordIdForKey } from '../stores/route-key-store'

// `id` is the record id: a document route's URL key may be its number, which
// recordIdForKey turns into the id the route read.
export type StackScreen = { key: string; name: string; id: string }

// The parts of a navigation state these functions read. A nested state that is not built
// yet (a partial state) may have routes with no key.
type StackRoute = {
    key?: string
    name: string
    params?: object
    state?: StackState
}

type StackState = { key?: string; index?: number; routes: readonly StackRoute[] }

type ScreenRef = { name: string; id: string }

function idOf(params: object | undefined): string {
    if (params === undefined || !('id' in params)) return ''
    return typeof params.id === 'string' ? params.id : ''
}

// The child screen a nested route was pushed with, before its own state is set:
// `params.screen` and that screen's `params.params.id`.
function pendingChild(params: object | undefined): ScreenRef | null {
    if (params === undefined || !('screen' in params) || typeof params.screen !== 'string') {
        return null
    }
    const inner = 'params' in params && typeof params.params === 'object' ? params.params : null
    return { name: params.screen, id: idOf(inner ?? undefined) }
}

// The root route each flat screen that these functions build belongs to (its key), so two
// root routes with the same name (two `bills/[id]` routes, or two `invoices` kind routes)
// are told apart. It is kept by screen object, so a flat screen keeps its three fields. A
// screen built elsewhere is in no map entry and counts as its own root route.
const rootRouteOf = new WeakMap<StackScreen, string>()

function inRootRoute(screen: StackScreen, rootKey: string): StackScreen {
    rootRouteOf.set(screen, rootKey)
    return screen
}

function sameRootRoute(a: StackScreen, b: StackScreen): boolean {
    const root = rootRouteOf.get(a)
    return root !== undefined && root === rootRouteOf.get(b)
}

function childScreens(parentName: string, parentKey: string, state: StackState): StackScreen[] {
    return state.routes.map((child, index) =>
        inRootRoute(
            {
                key: child.key ?? `${parentKey}-${index}`,
                name: `${parentName}/${child.name}`,
                id: recordIdForKey(`${parentName}/${child.name}`, idOf(child.params)),
            },
            parentKey
        )
    )
}

function screensOfRoute(route: StackRoute, index: number): StackScreen[] {
    const key = route.key ?? `root-${index}`
    if (route.state !== undefined) return childScreens(route.name, key, route.state)
    const pending = pendingChild(route.params)
    const name = pending === null ? route.name : `${route.name}/${pending.name}`
    const urlKey = pending === null ? idOf(route.params) : pending.id
    const screen = { key, name, id: recordIdForKey(name, urlKey) }
    return [inRootRoute(screen, key)]
}

// A route with a nested state gives one screen per child route, named `<route>/<child>`,
// with the child's key and `params.id`; a nested route whose state is not set yet gives
// one screen from `params.screen`; any other route gives itself.
export function flattenStack(state: StackState): StackScreen[] {
    return state.routes.flatMap(screensOfRoute)
}

// A flat screen below a kind route, with the key of the root route it belongs to.
export type BelowScreen = ScreenRef & { root: string }

// Every flat screen of the root routes below `routeKey`, lowest first; empty when
// `routeKey` is the first route (or not in the stack).
export function screensBelowRoute(state: StackState, routeKey: string): BelowScreen[] {
    const index = state.routes.findIndex(route => route.key === routeKey)
    if (index <= 0) return []
    return state.routes.slice(0, index).flatMap((route, routeIndex) =>
        screensOfRoute(route, routeIndex).map(screen => ({
            name: screen.name,
            id: screen.id,
            root: route.key ?? `root-${routeIndex}`,
        }))
    )
}

// The index of the root route right below `routeKey` when it is the kind route `kindRoute`
// with the record `id` on top of its child stack (`<kindRoute>/[id]`); -1 otherwise. A
// null `id` matches any record on top.
export function kindRouteBelowShowing(
    state: StackState,
    routeKey: string,
    kindRoute: string,
    id: string | null
): number {
    const below = state.routes.findIndex(route => route.key === routeKey) - 1
    if (below < 0) return -1
    const route = state.routes[below]
    if (route.name !== kindRoute) return -1
    const top = screensOfRoute(route, below).at(-1)
    if (top?.name !== `${kindRoute}/[id]`) return -1
    return id === null || top.id === id ? below : -1
}

// screensBelowRoute as one string, so a navigation-state selector returns a value that
// stays equal between renders while the screens below do not change. Route keys, route
// names and record ids hold no tab or line break.
export function belowSignature(state: StackState, routeKey: string): string {
    return screensBelowRoute(state, routeKey)
        .map(screen => `${screen.root}\t${screen.name}\t${screen.id}`)
        .join('\n')
}

export function screensOfSignature(signature: string): BelowScreen[] {
    if (signature === '') return []
    return signature.split('\n').map(line => {
        const [root = '', name = '', id = ''] = line.split('\t')
        return { root, name, id }
    })
}

/**
 * What a screen of a kind's child stack sees: every flat screen below the kind route
 * (lowest first; the nearest has the key `below`, the others `below-<distance>`), then the
 * child routes named `<kindRoute>/<child>`. The screens below keep their root routes, so
 * screensAboveTarget tells two screens of one root route below from two root routes.
 */
export function nestedStack(
    below: readonly BelowScreen[],
    kindRoute: string,
    childState: StackState
): StackScreen[] {
    const nearest = below.length - 1
    const belowScreens = below.map((screen, index) =>
        inRootRoute(
            {
                key: index === nearest ? 'below' : `below-${nearest - index}`,
                name: screen.name,
                id: screen.id,
            },
            `below:${screen.root}`
        )
    )
    return [...belowScreens, ...childScreens(kindRoute, kindRoute, childState)]
}

/**
 * How many screens to pop from `key` to show the screen `target`: the last screen below
 * `key` with the target's name and id. 0 when it is not below, or when it is not the top
 * screen of its root route (a screen of the same child stack lies above it, so a pop would
 * show that one). Two root routes are told apart by their keys, not their names.
 * Pass the screen objects that `flattenStack` / `nestedStack` return, unmapped: the root
 * route of each is looked up by object, so a copied screen counts as its own root route.
 */
export function screensAboveTarget(
    screens: readonly StackScreen[],
    key: string,
    target: ScreenRef
): number {
    const index = screens.findIndex(screen => screen.key === key)
    if (index <= 0) return 0
    const found = screens
        .slice(0, index)
        .findLastIndex(screen => screen.name === target.name && screen.id === target.id)
    if (found < 0) return 0
    if (found + 1 < index && sameRootRoute(screens[found], screens[found + 1])) return 0
    return index - found
}

/**
 * How a screen pops `count` screens. `ownIndex` is its index in its own stack. A screen of
 * a kind's child stack whose target lies below the kind route pops root routes from the
 * root stack, the kind route first (rootRoutesAbove; a pop inside a child stack never
 * removes its first route); otherwise the screen pops `count` screens of its own stack.
 */
export function popPlan(
    ownIndex: number,
    count: number,
    isNested: boolean
): { own: number; kindRoute: boolean } {
    if (isNested && count > ownIndex) return { own: 0, kindRoute: true }
    return { own: count, kindRoute: false }
}

/**
 * The number of root routes to pop to show the flat screen `count` screens below the flat
 * screen `key`: a root route's key, or the key of a child route of a kind route (a pop
 * past its kind route). A root route with a child stack holds several flat screens, but a
 * pop of the root stack removes the whole route.
 */
export function rootRoutesAbove(state: StackState, key: string, count: number): number {
    const owners = state.routes.flatMap((route, index) =>
        screensOfRoute(route, index).map(() => index)
    )
    const flat = flattenStack(state)
    const ownFlat = flat.findIndex(screen => screen.key === key)
    if (ownFlat < count) return count
    return owners[ownFlat] - owners[ownFlat - count]
}

function bookSlugOf(params: object | undefined): string | null {
    if (params === undefined || !('bookSlug' in params)) return null
    return typeof params.bookSlug === 'string' ? params.bookSlug : null
}

/**
 * For the Books landing (screens/index.tsx) at `index` of Books' outer stack: the number of
 * routes to pop to show the nearest `[bookSlug]` route below it with the book `slug`, or 0
 * when none is there and the landing replaces itself. A second `/a/books` while the first
 * is still landing pushes the landing over that book; popping back keeps one copy of it.
 */
export function bookRoutePopCount(
    routes: readonly StackRoute[],
    index: number,
    slug: string
): number {
    for (let below = index - 1; below >= 0; below--) {
        const route = routes[below]
        if (route.name === '[bookSlug]' && bookSlugOf(route.params) === slug) return index - below
    }
    return 0
}

// A stack action pinned to its route: `source` is the route it acts from, `target` the
// stack that holds it.
export type PinnedTo = { source: string; target: string }

export type BookLandPlan =
    | { kind: 'replace' }
    | { kind: 'pop'; count: number; dashboard: PinnedTo | null }

export type BookPopPlan = Extract<BookLandPlan, { kind: 'pop' }>

/**
 * How Books' outer stack, focused at `index`, shows the book `slug`: replace the focused
 * route, or pop back to the nearest copy of that book below it, so the stack never holds
 * two. After a pop the book shows its dashboard, by a move pinned to the screen its own
 * stack shows; none when that stack is not built (the book's layout drops its stack while
 * another book is entered, and builds it again at the dashboard).
 */
export function bookLandPlan(
    state: { index: number; routes: readonly StackRoute[] },
    slug: string
): BookLandPlan {
    const count = bookRoutePopCount(state.routes, state.index, slug)
    if (count === 0) return { kind: 'replace' }
    const book = state.routes[state.index - count]?.state
    const shown = book?.routes[book.index ?? 0]
    const dashboard = book?.key && shown?.key ? { source: shown.key, target: book.key } : null
    return { kind: 'pop', count, dashboard }
}

// The route that brings Books' outer stack to the front: the highest route on its path that
// is not focused in its own navigator (core Settings shows another package tab).
export type BooksEntry = { name: string; target: string }

// A pop back to a copy of the book `slug` that Books' outer stack holds below its focused
// route, pinned to that route. `held` is the route key of that copy. `entry` is null when
// the stack is on the focused path.
export type BookSwitchPop = BookPopPlan & {
    stack: PinnedTo
    held: string
    entry: BooksEntry | null
}

export type BookSwitchPlan = { kind: 'replace' } | { kind: 'outside' } | BookSwitchPop

function focusedIndex(state: StackState): number {
    return state.index ?? state.routes.length - 1
}

function popToCopy(
    state: StackState,
    slug: string,
    entry: BooksEntry | null
): BookSwitchPop | null {
    const index = focusedIndex(state)
    const focused = state.routes[index]
    if (!state.key || !focused?.key) return null
    const plan = bookLandPlan({ index, routes: state.routes }, slug)
    if (plan.kind === 'replace') return null
    const held = state.routes[index - plan.count]?.key
    if (!held) return null
    return { ...plan, stack: { source: focused.key, target: state.key }, held, entry }
}

type FoundStack = { stack: StackState; entry: BooksEntry | null }

// Books' outer stack anywhere in the root state: the first stack that holds a book route.
// The Books tab stays mounted while another package is shown, so its stack stays there.
// The entry is overwritten on the way up, so it is the highest hidden route.
function booksStack(state: StackState): FoundStack | null {
    if (state.routes.some(route => route.name === '[bookSlug]')) {
        return { stack: state, entry: null }
    }
    for (const [index, route] of state.routes.entries()) {
        const found = route.state ? booksStack(route.state) : null
        if (!found) continue
        if (index === focusedIndex(state) || !state.key) return found
        return { ...found, entry: { name: route.name, target: state.key } }
    }
    return null
}

/**
 * The move to the book `slug`, from inside Books or from another package. It reads the
 * root state. Inside Books, the outer stack is the one on the focused path whose focused
 * route is a book: pop back to a copy of the book below that route, else replace. Outside
 * Books (core Settings) the Books stack is not shown but stays mounted, and a push to a
 * book path goes into it. So when that stack holds a copy of the book below its focused
 * route, the plan pops back to it and names the route that brings Books to the front;
 * else `outside` (also when the navigation is not ready).
 */
export function bookSwitchPlan(root: StackState | undefined, slug: string): BookSwitchPlan {
    let state = root
    while (state) {
        const focused = state.routes[focusedIndex(state)]
        if (!focused) break
        if (focused.name === '[bookSlug]') {
            return popToCopy(state, slug, null) ?? { kind: 'replace' }
        }
        state = focused.state
    }
    const found = root ? booksStack(root) : null
    return (found && popToCopy(found.stack, slug, found.entry)) ?? { kind: 'outside' }
}

export type BookOpenStep =
    | { kind: 'pop'; count: number; pinned: PinnedTo }
    | { kind: 'dashboard'; pinned: PinnedTo }
    | { kind: 'entry'; name: string; target: string }
    | { kind: 'push-after-pop' }

/**
 * The moves, in order, that open a screen in the copy of a book that the plan goes back
 * to. The pop and the dashboard are stack actions pinned to their routes, sent at once. For
 * the dashboard the entry route then brings Books to the front when another package is
 * shown, also pinned. Any other screen is a router push that waits for the pop
 * (`push-after-pop`): the copy's own stack is not built while another book is entered, so
 * no stack action can reach it, and the router (expo-router's state-bearing actions) is
 * the only way to build it at a named screen. That push also brings Books to the front.
 */
export function bookOpenSteps(plan: BookSwitchPop, isDashboard: boolean): BookOpenStep[] {
    const steps: BookOpenStep[] = [{ kind: 'pop', count: plan.count, pinned: plan.stack }]
    if (plan.dashboard) steps.push({ kind: 'dashboard', pinned: plan.dashboard })
    if (!isDashboard) steps.push({ kind: 'push-after-pop' })
    else if (plan.entry) steps.push({ kind: 'entry', ...plan.entry })
    return steps
}

type TopBook = { slug: string | null; key: string | undefined; isShown: boolean }

// The focused route of Books' outer stack (its book and its key), and whether that stack is
// on the focused path.
function topBook(root: StackState): TopBook | null {
    const shown = shownBookRoute(root)
    if (shown) return { slug: bookSlugOf(shown.params), key: shown.key, isShown: true }
    const found = booksStack(root)
    const top = found?.stack.routes[focusedIndex(found.stack)]
    return top ? { slug: bookSlugOf(top.params), key: top.key, isShown: false } : null
}

/**
 * The book route (`[bookSlug]`) on the focused path of the root state: the book whose
 * screen is shown. Null when Books is not shown or the navigation is not ready.
 */
export function shownBookRoute(root: StackState | undefined): StackRoute | null {
    let state = root
    while (state) {
        const focused: StackRoute | undefined = state.routes[focusedIndex(state)]
        if (!focused) break
        if (focused.name === '[bookSlug]') return focused
        state = focused.state
    }
    return null
}

/**
 * The keys of the focused routes from the root down: the screen that is shown. Two states
 * with the same path show the same screen.
 */
export function shownPath(root: StackState | undefined): string {
    const keys: string[] = []
    let state = root
    while (state) {
        const focused: StackRoute | undefined = state.routes[focusedIndex(state)]
        if (!focused) break
        keys.push(focused.key ?? focused.name)
        state = focused.state
    }
    return keys.join('/')
}

/**
 * Whether the push of `push-after-pop` may run, read at the first navigation state after
 * the pop (`root`). The pop must have landed: the held copy (`held`, its route key) is the
 * focused route of Books' outer stack. A route of the same book with another key is a copy
 * that something else pushed. And nothing else moved the person: Books is still shown when
 * it was shown, and when another package was shown, the same screen is still shown
 * (`shownBefore`, the shownPath when the move started). The state is read, not the URL:
 * until the copy's own stack is built, the URL holds no book. Else the push would pull the
 * person away.
 */
export function pushAfterPopIsSafe(input: {
    root: StackState | undefined
    slug: string
    held: string
    isShown: boolean
    shownBefore: string
}): boolean {
    const top = input.root ? topBook(input.root) : null
    if (top?.slug !== input.slug || top.key !== input.held) return false
    if (top.isShown !== input.isShown) return false
    return input.isShown || shownPath(input.root) === input.shownBefore
}
