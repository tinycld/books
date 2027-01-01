import type { LevelSource } from '../shared/access-level'

/** `manager` is an owner or an admin: a viewer of another role cannot read which of the two. */
export type OrgRole = 'owner' | 'admin' | 'manager' | 'member' | 'guest'
export type CoreAccess = 'none' | 'readonly' | 'full'
export type BooksLevel = 'none' | 'read_only' | 'bookkeeper' | 'admin'
export type MemberRole = Exclude<BooksLevel, 'none'>
export type RoleChoice = MemberRole | 'default'

export type LevelWrite =
    | { table: 'org_pkg_access'; op: 'insert'; access: CoreAccess }
    | { table: 'org_pkg_access'; op: 'update'; id: string; access: CoreAccess }
    | { table: 'admins'; op: 'insert' }
    | { table: 'admins'; op: 'delete'; id: string }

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

export const ROLE_CHOICES: readonly RoleChoice[] = ['default', 'read_only', 'bookkeeper', 'admin']

export const levelOption = (value: string) => ACCESS_LEVELS.find(level => level.value === value)
export const levelLabel = (value: string) => levelOption(value)?.label ?? value

// A guest is never an admin of a book or of Books, and the server refuses it
export const levelsFor = (orgRole: OrgRole) =>
    ACCESS_LEVELS.filter(level => orgRole !== 'guest' || level.value !== 'admin')

/** The choices of the role of a person in a book. */
export function roleOptions(input: {
    orgRole: OrgRole
    /** Undefined also when the viewer cannot read the rows of core */
    coreAccess: CoreAccess | undefined
    canReadCore: boolean
    /** Where the present level of the person comes from */
    source: LevelSource | null
    memberRole: MemberRole | undefined
    defaultLevel: string
}): { value: RoleChoice; label: string }[] {
    const { orgRole, coreAccess, canReadCore, source, memberRole, defaultLevel } = input
    const isGuest = orgRole === 'guest'
    // For a guest with no level, only a role in the book counts
    const hasDefault =
        !isGuest || coreAccess === 'full' || coreAccess === 'readonly' || source === 'default'
    // A member of the book hides the level that a viewer without the rows of core cannot read
    const isUnknown = !canReadCore && memberRole !== undefined && defaultLevel !== 'none'
    const defaultLabel = () => {
        if (hasDefault) return `Book default (${levelLabel(defaultLevel)})`
        return isUnknown ? 'No role (default can apply)' : 'No role in this book'
    }
    const labelOf = (choice: RoleChoice) => {
        if (choice === 'default') return defaultLabel()
        // Only a role from before the person became a guest
        if (choice === 'admin' && isGuest) return 'Admin (no effect for a guest)'
        return levelLabel(choice)
    }
    return ROLE_CHOICES.filter(
        choice => !isGuest || choice !== 'admin' || memberRole === 'admin'
    ).map(value => ({ value, label: labelOf(value) }))
}

const SOURCE_LABELS: Record<LevelSource, string> = {
    org_role: 'Organization role',
    package: 'Core access',
    books_admin: 'Books admin',
    member: 'Role in this book',
    default: 'Book default',
}

export const sourceLabel = (source: LevelSource) => SOURCE_LABELS[source]

// With no row of core, the role of the person gives the access
const defaultCoreAccess = (role: string): CoreAccess => (role === 'guest' ? 'none' : 'full')

/**
 * Why a person has no access to a book, or null when the rows that the viewer reads do not say. The row of a person
 * who has access says its source itself.
 */
export function noRowSource(input: {
    orgRole: OrgRole
    coreAccess: CoreAccess | undefined
    canReadCore: boolean
    memberRole: string | undefined
    defaultLevel: string
}): LevelSource | null {
    const { orgRole, coreAccess, canReadCore, memberRole, defaultLevel } = input
    // The book gives a level, so only the access of core takes it away
    if ((memberRole ?? defaultLevel) !== 'none') return 'package'
    if (!canReadCore) return null
    return (coreAccess ?? defaultCoreAccess(orgRole)) === 'full' ? 'default' : 'package'
}

// Only an owner or an admin writes the access rows of core. A Books admin of another role writes `books/admins`
const LEVELS_WITHOUT_CORE: BooksLevel[] = ['bookkeeper', 'admin']

const LOCKED_ROLES: Partial<Record<OrgRole, string>> = {
    owner: 'Organization owner',
    admin: 'Organization admin',
    manager: 'Organization owner or admin',
}

// The screen is of one book, and the level of core is not
const GUEST_LEVEL_HINT =
    'For all books: Bookkeeper and Read-only also open each book with a default access, Read-only allows no changes, and None closes all. For one book only, use Role in this book.'

export function accessRowControl(input: {
    viewerOrgRole: string
    viewerIsBooksAdmin: boolean
    viewerIsSelf: boolean
    targetOrgRole: OrgRole
    level: BooksLevel
}): {
    lockedText: string | null
    options: BooksLevel[]
    disabledText: string | null
    /** What a choice of a level does that the screen of one book does not show */
    hint: string | null
} {
    const { viewerOrgRole, viewerIsBooksAdmin, viewerIsSelf, targetOrgRole, level } = input
    const locked = (lockedText: string) => ({
        lockedText,
        options: [],
        disabledText: null,
        hint: null,
    })
    const lockedRole = LOCKED_ROLES[targetOrgRole]
    if (lockedRole) return locked(lockedRole)
    if (viewerIsSelf) return locked('You cannot change your own access.')
    const open = (options: BooksLevel[]) => ({
        lockedText: null,
        options,
        disabledText: null,
        hint: targetOrgRole === 'guest' ? GUEST_LEVEL_HINT : null,
    })
    if (viewerOrgRole === 'owner' || viewerOrgRole === 'admin') {
        return open(levelsFor(targetOrgRole).map(option => option.value))
    }
    // A Books admin changes only who is a Books admin, and a guest never is one
    const canChoose = viewerIsBooksAdmin && targetOrgRole !== 'guest'
    if (canChoose && LEVELS_WITHOUT_CORE.includes(level)) return open(LEVELS_WITHOUT_CORE)
    return {
        lockedText: null,
        options: [],
        disabledText: 'Ask an organization owner or admin to change this.',
        hint: null,
    }
}

const CORE_ACCESS_OF: Record<BooksLevel, CoreAccess> = {
    none: 'none',
    read_only: 'readonly',
    bookkeeper: 'full',
    admin: 'full',
}

export function levelPlan(input: {
    level: BooksLevel
    targetOrgRole: OrgRole
    /** Only an owner or an admin of the organization reads and writes the rows of core */
    canWriteCore: boolean
    coreRow: { id: string; access: CoreAccess } | undefined
    adminRow: { id: string } | undefined
}): LevelWrite[] {
    const { level, targetOrgRole, canWriteCore, coreRow, adminRow } = input
    const access = CORE_ACCESS_OF[level]
    const writes: LevelWrite[] = []
    // A guest with no row has no level, which is not `none`: a membership counts for them. So each choice writes a row
    const isUnset = targetOrgRole === 'guest' && coreRow === undefined
    const now = isUnset ? undefined : (coreRow?.access ?? defaultCoreAccess(targetOrgRole))
    if (canWriteCore && now !== access) {
        writes.push(
            coreRow
                ? { table: 'org_pkg_access', op: 'update', id: coreRow.id, access }
                : { table: 'org_pkg_access', op: 'insert', access }
        )
    }
    if (level === 'admin' && !adminRow) writes.push({ table: 'admins', op: 'insert' })
    if (level !== 'admin' && adminRow) {
        writes.push({ table: 'admins', op: 'delete', id: adminRow.id })
    }
    return writes
}

export function filterPeople<T extends { name: string; email: string }>(
    people: readonly T[],
    text: string
): T[] {
    const needle = text.trim().toLowerCase()
    if (!needle) return [...people]
    return people.filter(
        person =>
            person.name.toLowerCase().includes(needle) ||
            person.email.toLowerCase().includes(needle)
    )
}
