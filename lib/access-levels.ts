import { type AccessInput, levelInBook } from '../shared/access-level'

export type OrgRole = 'owner' | 'admin' | 'member' | 'guest'
export type CoreAccess = 'none' | 'readonly' | 'full'
export type BooksLevel = 'none' | 'read_only' | 'bookkeeper' | 'admin'
export type MemberRole = Exclude<BooksLevel, 'none'>
export type RoleChoice = MemberRole | 'default'
export type LevelSource = 'org-role' | 'core-access' | 'books-admin' | 'book-role' | 'book-default'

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

const SOURCE_LABELS: Record<LevelSource, string> = {
    'org-role': 'Organization role',
    'core-access': 'Core access',
    'books-admin': 'Books admin',
    'book-role': 'Role in this book',
    'book-default': 'Book default',
}

export const sourceLabel = (source: LevelSource) => SOURCE_LABELS[source]

// With no row of core, the role of the person gives the access
const defaultCoreAccess = (role: string): CoreAccess => (role === 'guest' ? 'none' : 'full')

/** Why the person has the level, in the order of `shared/access-level.ts`. */
export function levelSource(input: {
    orgRole: string
    coreAccess: CoreAccess | undefined
    isBooksAdmin: boolean
    memberRole: string | undefined
}): LevelSource {
    const { orgRole, coreAccess, isBooksAdmin, memberRole } = input
    if (orgRole === 'owner' || orgRole === 'admin') return 'org-role'
    if ((coreAccess ?? defaultCoreAccess(orgRole)) !== 'full') return 'core-access'
    if (isBooksAdmin) return 'books-admin'
    return memberRole ? 'book-role' : 'book-default'
}

const CORE_ACCESSES: CoreAccess[] = ['none', 'readonly', 'full']

/**
 * The source, or null when the rows that the viewer reads do not give it. Only an owner or an admin of the
 * organization reads the access of core of another person. Each access that gives the level must give one source.
 */
export function knownSource(
    input: Parameters<typeof levelSource>[0] & {
        canReadCore: boolean
        /** The default level of the book */
        defaultLevel: string
        level: BooksLevel
    }
): LevelSource | null {
    const { canReadCore, defaultLevel, level, ...person } = input
    const isFixedByRole = person.orgRole === 'owner' || person.orgRole === 'admin'
    if (canReadCore || isFixedByRole) return levelSource(person)
    const sources = CORE_ACCESSES.filter(
        packageAccess =>
            (levelInBook({
                role: person.orgRole,
                disabled: false,
                packageAccess,
                isBooksAdmin: person.isBooksAdmin,
                memberRole: (person.memberRole as MemberRole | undefined) ?? null,
                defaultLevel: defaultLevel as AccessInput['defaultLevel'],
                isArchived: false,
            }) ?? 'none') === level
    ).map(coreAccess => levelSource({ ...person, coreAccess }))
    const [first, ...others] = new Set(sources)
    return first && others.length === 0 ? first : null
}

// Only an owner or an admin writes the access rows of core. A Books admin of another role writes `books/admins`
const LEVELS_WITHOUT_CORE: BooksLevel[] = ['bookkeeper', 'admin']

export function accessRowControl(input: {
    viewerOrgRole: string
    viewerIsSelf: boolean
    targetOrgRole: string
    level: BooksLevel
}): { lockedText: string | null; options: BooksLevel[]; disabledText: string | null } {
    const { viewerOrgRole, viewerIsSelf, targetOrgRole, level } = input
    const locked = (lockedText: string) => ({ lockedText, options: [], disabledText: null })
    if (targetOrgRole === 'owner') return locked('Organization owner')
    if (targetOrgRole === 'admin') return locked('Organization admin')
    if (viewerIsSelf) return locked('You cannot change your own access.')
    const open = (options: BooksLevel[]) => ({ lockedText: null, options, disabledText: null })
    if (viewerOrgRole === 'owner' || viewerOrgRole === 'admin') {
        return open(ACCESS_LEVELS.map(option => option.value))
    }
    if (LEVELS_WITHOUT_CORE.includes(level)) return open(LEVELS_WITHOUT_CORE)
    return {
        lockedText: null,
        options: [],
        disabledText: 'Ask an organization owner or admin to change this.',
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
    targetOrgRole: string
    coreRow: { id: string; access: CoreAccess } | undefined
    adminRow: { id: string } | undefined
}): LevelWrite[] {
    const { level, targetOrgRole, coreRow, adminRow } = input
    const access = CORE_ACCESS_OF[level]
    const writes: LevelWrite[] = []
    if ((coreRow?.access ?? defaultCoreAccess(targetOrgRole)) !== access) {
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
