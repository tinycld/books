import type { BooksLevel } from './access'

export type OrgRole = 'owner' | 'admin' | 'member' | 'guest'
export type CoreAccess = 'none' | 'readonly' | 'full'

export type LevelWrite =
    | { table: 'org_pkg_access'; op: 'insert'; access: CoreAccess }
    | { table: 'org_pkg_access'; op: 'update'; id: string; access: CoreAccess }
    | { table: 'books_admins'; op: 'insert' }
    | { table: 'books_admins'; op: 'delete'; id: string }

export const ACCESS_LEVELS: { value: BooksLevel; label: string; description: string }[] = [
    { value: 'none', label: 'None', description: 'Cannot open Books.' },
    {
        value: 'read_only',
        label: 'Read-only',
        description: 'Can see everything and change nothing.',
    },
    {
        value: 'bookkeeper',
        label: 'Bookkeeper',
        description: 'Can enter and post entries and manage accounts. Cannot change settings.',
    },
    {
        value: 'admin',
        label: 'Admin',
        description:
            'Everything a bookkeeper can do, plus settings, access, and close-date overrides.',
    },
]

export function asBooksLevel(value: string | undefined): BooksLevel | undefined {
    return ACCESS_LEVELS.find(l => l.value === value)?.value
}

export function levelDescription(level: BooksLevel): string {
    return ACCESS_LEVELS.find(l => l.value === level)?.description ?? ''
}

export function levelLabel(level: BooksLevel): string {
    return ACCESS_LEVELS.find(l => l.value === level)?.label ?? level
}

export function levelWrites(level: BooksLevel): { access: CoreAccess; adminRow: boolean } {
    if (level === 'none') return { access: 'none', adminRow: false }
    if (level === 'read_only') return { access: 'readonly', adminRow: false }
    return { access: 'full', adminRow: level === 'admin' }
}

const GRANT_LEVELS: BooksLevel[] = ['bookkeeper', 'admin']

export const ARCHIVED_LEVEL_TEXT =
    'This book is archived. Change the Books level from a book that is not archived.'

export function accessRowControl(input: {
    viewerOrgRole: OrgRole
    viewerIsSelf: boolean
    targetOrgRole: OrgRole
    level: BooksLevel
    archived: boolean
}): { lockedText: string | null; options: BooksLevel[]; disabledText: string | null } {
    const { viewerOrgRole, viewerIsSelf, targetOrgRole, level } = input
    const locked = (lockedText: string) => ({ lockedText, options: [], disabledText: null })
    if (targetOrgRole === 'owner') return locked('Organization owner')
    if (targetOrgRole === 'admin') return locked('Organization admin')
    if (viewerIsSelf) return locked('You cannot change your own access.')
    // The server takes this org-wide write in an archived book, but the row shows the level the
    // archive caps, so the chosen level would never show and its reload check would fail.
    if (input.archived) {
        return { lockedText: null, options: [], disabledText: ARCHIVED_LEVEL_TEXT }
    }
    if (viewerOrgRole === 'owner' || viewerOrgRole === 'admin') {
        return { lockedText: null, options: ACCESS_LEVELS.map(l => l.value), disabledText: null }
    }
    if (GRANT_LEVELS.includes(level)) {
        return { lockedText: null, options: GRANT_LEVELS, disabledText: null }
    }
    return {
        lockedText: null,
        options: [],
        disabledText: 'Ask an organization owner or admin to change this.',
    }
}

export function levelPlan(input: {
    userId: string
    level: BooksLevel
    targetOrgRole: OrgRole
    coreRow: { id: string; access: CoreAccess } | undefined
    adminRow: { id: string } | undefined
}): LevelWrite[] {
    const { level, targetOrgRole, coreRow, adminRow } = input
    const wanted = levelWrites(level)
    const writes: LevelWrite[] = []
    // An absent core row resolves to the books_access view's default.
    const current = coreRow?.access ?? (targetOrgRole === 'guest' ? 'none' : 'full')
    if (current !== wanted.access) {
        writes.push(
            coreRow
                ? { table: 'org_pkg_access', op: 'update', id: coreRow.id, access: wanted.access }
                : { table: 'org_pkg_access', op: 'insert', access: wanted.access }
        )
    }
    if (wanted.adminRow && !adminRow) writes.push({ table: 'books_admins', op: 'insert' })
    if (!wanted.adminRow && adminRow) {
        writes.push({ table: 'books_admins', op: 'delete', id: adminRow.id })
    }
    return writes
}

export type MemberRole = 'read_only' | 'bookkeeper' | 'admin'
export type DefaultLevel = 'none' | 'read_only' | 'bookkeeper'
export type LevelSource = 'org-role' | 'core-access' | 'books-admin' | 'book-role' | 'book-default'

type LevelInput = {
    orgRole: OrgRole
    coreAccess: CoreAccess | undefined
    isBooksAdmin: boolean
    memberRole: MemberRole | undefined
    defaultLevel: DefaultLevel
}

const SOURCE_LABELS: Record<LevelSource, string> = {
    'org-role': 'Organization role',
    'core-access': 'Core access',
    'books-admin': 'Books admin',
    'book-role': 'Role in this book',
    'book-default': 'Book default',
}

// The order of the books_access view (migrations 2100000056 and 2100000061; server
// book_access_test.go pins the table), so a change to the view must change this too. An
// absent core row resolves to the view's default.
export function levelSource(input: LevelInput): LevelSource {
    const { orgRole, coreAccess, isBooksAdmin, memberRole } = input
    const core = coreAccess ?? (orgRole === 'guest' ? 'none' : 'full')
    if (orgRole === 'owner' || orgRole === 'admin') return 'org-role'
    if (core !== 'full') return 'core-access'
    if (isBooksAdmin) return 'books-admin'
    if (memberRole) return 'book-role'
    return 'book-default'
}

// The org role and a Books admin grant come before the member row, so the row would not
// change the level; the viewer's own row is never theirs to change.
export function isRoleSelectDisabled(input: {
    source: LevelSource
    isSelf: boolean
    isPending: boolean
}): boolean {
    const { source, isSelf, isPending } = input
    return source === 'org-role' || source === 'books-admin' || isSelf || isPending
}

export function sourceLabel(source: LevelSource): string {
    return SOURCE_LABELS[source]
}

// The level the books_access view gives, so a role change can tell whether its reload brought
// the new level back. An archived book caps every level above read_only.
export function resolvedLevel(input: LevelInput & { archived: boolean }): BooksLevel {
    const source = levelSource(input)
    const grant = input.memberRole ?? input.defaultLevel
    const level = uncappedLevel(source, input.coreAccess, grant)
    if (input.archived && (level === 'bookkeeper' || level === 'admin')) return 'read_only'
    return level
}

function uncappedLevel(
    source: LevelSource,
    coreAccess: CoreAccess | undefined,
    grant: MemberRole | DefaultLevel
): BooksLevel {
    if (source === 'org-role' || source === 'books-admin') return 'admin'
    if (source !== 'core-access') return grant
    return coreAccess === 'readonly' && grant !== 'none' ? 'read_only' : 'none'
}

export function filterPeople<T extends { name: string; email: string }>(
    people: readonly T[],
    text: string
): T[] {
    const needle = text.trim().toLowerCase()
    if (!needle) return [...people]
    return people.filter(
        p => p.name.toLowerCase().includes(needle) || p.email.toLowerCase().includes(needle)
    )
}
