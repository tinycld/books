// The screen the book switcher opens in the book it moves to: the same page when it can.
// Pure, so each rule is unit-tested; hooks/useBookSwitcher.ts reads the live state.
//
// A route param named `id` or ending in `Id` names a record of the old book, which the new
// book does not hold (tests/switch-param-names.test.ts keeps the names true). The target is
// the first of: the highest screen of the current book's stack that names no record (so a
// record opened from its list gives the list, and any other record the screen Back opens);
// the top screen's route trimmed from its first record segment until it names a route; the
// dashboard.

import { BOOKS_REPORT_ROUTE } from './books-report-route'
import { canOpenSection, SETTINGS_SECTIONS, type SectionId } from './settings-sections'

export type SwitchScreen = { pattern: string; params: Readonly<Record<string, unknown>> }

// The user's access in the target book: write access (its level, capped when archived) and
// the admin flags of canOpenSection.
export type BookGates = {
    canWrite: boolean
    isAdmin: boolean
    isBooksAdmin: boolean
    isBookAdmin: boolean
}

// One Settings section; the user may lack its gate in the target book.
const SETTINGS_SECTION_ROUTE = 'settings/[section]'

const DASHBOARD = 'dashboard'

// The book root redirects to the dashboard, and the dashboard shows the setup card of a
// book that is not set up, so neither is opened by name.
const DASHBOARD_ALIASES: ReadonlySet<string> = new Set(['', 'setup'])

// A last segment that opens a form to write with.
const WRITE_PAGES: ReadonlySet<string> = new Set(['new', 'edit', 'import'])

// A report row is shared by all books, so the report opens in the new book too. Its query
// (the drill panel, the record beside it, the param chips) can hold record ids of the old
// book, and the URL does not tell which, so the report opens with its own defaults.
const QUERY_DROPPING_ROUTES: ReadonlySet<string> = new Set([BOOKS_REPORT_ROUTE])

// Keys the navigation state adds to a route's params; none is a URL param.
const NAVIGATION_KEYS: ReadonlySet<string> = new Set(['bookSlug', 'screen', 'params', 'initial'])

export function isRecordIdName(name: string): boolean {
    return name === 'id' || /^[a-z]\w*Id$/.test(name)
}

function dynamicName(segment: string): string | null {
    return /^\[(?:\.\.\.)?(\w+)\]$/.exec(segment)?.[1] ?? null
}

function segmentsOf(pattern: string): string[] {
    return pattern === '' ? [] : pattern.split('/')
}

function namesRecord(segment: string): boolean {
    const name = dynamicName(segment)
    return name !== null && isRecordIdName(name)
}

function textValues(value: unknown): string[] {
    if (typeof value === 'string') return [value]
    if (Array.isArray(value)) return value.filter(item => typeof item === 'string')
    return []
}

function isSectionId(value: string | undefined): value is SectionId {
    return SETTINGS_SECTIONS.some(section => section.id === value)
}

// Whether the user may use the page `pattern` in the target book: a write page needs write
// access, and a Settings section the same gate the Settings screen uses (canOpenSection).
function allows(pattern: string, params: SwitchScreen['params'], gates: BookGates): boolean {
    if (WRITE_PAGES.has(segmentsOf(pattern).at(-1) ?? '')) return gates.canWrite
    if (pattern !== SETTINGS_SECTION_ROUTE) return true
    const [section] = textValues(params.section)
    return !isSectionId(section) || canOpenSection(section, gates)
}

// The pattern the switcher opens for `pattern`, or null when it cannot open it. A page the
// user may not use gives the page one level up (a form its list, a section Settings).
function openable(
    pattern: string,
    params: SwitchScreen['params'],
    input: SwitchInput
): string | null {
    if (DASHBOARD_ALIASES.has(pattern)) return DASHBOARD
    if (!input.routes.has(pattern)) return null
    const segments = segmentsOf(pattern)
    if (segments.some(namesRecord)) return null
    if (allows(pattern, params, input.gates)) return pattern
    const parent = segments.slice(0, -1).join('/')
    return parent === '' ? null : openable(parent, params, input)
}

function fill(pattern: string, params: SwitchScreen['params']): string | null {
    const parts = segmentsOf(pattern).map(segment => {
        const name = dynamicName(segment)
        if (name === null) return segment
        const [value] = textValues(params[name])
        return value === undefined ? null : encodeURIComponent(value)
    })
    return parts.includes(null) ? null : parts.join('/')
}

function queryOf(pattern: string, params: SwitchScreen['params']): string {
    if (QUERY_DROPPING_ROUTES.has(pattern)) return ''
    const pathNames = new Set(segmentsOf(pattern).map(dynamicName))
    const pairs = Object.entries(params)
        .filter(([key]) => !NAVIGATION_KEYS.has(key) && !pathNames.has(key))
        .filter(([key]) => !isRecordIdName(key))
        .flatMap(([key, value]) =>
            textValues(value).map(text => `${key}=${encodeURIComponent(text)}`)
        )
    return pairs.length === 0 ? '' : `?${pairs.join('&')}`
}

// The book-relative path of `target` with the params of `screen`. The query belongs to the
// screen's own page, so it stays only when the target is that page.
function pathOf(target: string, screen: SwitchScreen): string | null {
    const path = fill(target, screen.params)
    if (path === null) return null
    return target === screen.pattern ? `${path}${queryOf(target, screen.params)}` : path
}

function fromStack(input: SwitchInput): string | null {
    for (const screen of [...input.screens].reverse()) {
        const target = openable(screen.pattern, screen.params, input)
        const path = target === null ? null : pathOf(target, screen)
        if (path !== null) return path
    }
    return null
}

// The top screen's route, cut at its first record segment, then made shorter one segment at
// a time until it is a route the switcher can open.
function fromTrim(input: SwitchInput): string | null {
    const top = input.screens.at(-1)
    if (!top) return null
    const segments = segmentsOf(top.pattern)
    const firstRecord = segments.findIndex(namesRecord)
    const end = firstRecord === -1 ? segments.length : firstRecord
    for (let length = end; length > 0; length--) {
        const target = openable(segments.slice(0, length).join('/'), top.params, input)
        const path = target === null ? null : pathOf(target, top)
        if (path !== null) return path
    }
    return null
}

type SwitchInput = {
    // The current book's stack, lowest first.
    screens: readonly SwitchScreen[]
    // The book-relative patterns of every Books route (the router's route tree).
    routes: ReadonlySet<string>
    // The user's gates in the target book.
    gates: BookGates
}

// The book-relative path to open in the target book.
export function switchTarget(input: SwitchInput): string {
    return fromStack(input) ?? fromTrim(input) ?? DASHBOARD
}

// The parts of a navigation route that bookScreensOf reads.
type NavRoute = { name: string; params?: object; state?: { routes: readonly NavRoute[] } }

function paramsOf(params: object | undefined): Record<string, unknown> {
    return params === undefined ? {} : { ...params }
}

function patternOfName(name: string): string {
    if (name === 'index') return ''
    return name.endsWith('/index') ? name.slice(0, -'/index'.length) : name
}

// A kind route whose own state is not built yet names its child in `params.screen`.
function pendingChild(params: object | undefined): { name: string; params: object } | null {
    if (params === undefined || !('screen' in params) || typeof params.screen !== 'string') {
        return null
    }
    const inner = 'params' in params && typeof params.params === 'object' ? params.params : null
    return { name: params.screen, params: inner ?? {} }
}

function screensOfRoute(route: NavRoute): SwitchScreen[] {
    const children = route.state?.routes
    if (children) {
        return children.map(child => ({
            pattern: patternOfName(`${route.name}/${child.name}`),
            params: paramsOf(child.params),
        }))
    }
    const pending = pendingChild(route.params)
    if (pending) {
        return [
            {
                pattern: patternOfName(`${route.name}/${pending.name}`),
                params: paramsOf(pending.params),
            },
        ]
    }
    return [{ pattern: patternOfName(route.name), params: paramsOf(route.params) }]
}

// Each screen of a book route's stack (shownBookRoute), lowest first, with its params. A
// kind route gives its child screens, named `<kind>/<child>`.
export function bookScreensOf(book: NavRoute | null): SwitchScreen[] {
    return book?.state?.routes.flatMap(screensOfRoute) ?? []
}
