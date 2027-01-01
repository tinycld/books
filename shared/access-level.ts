export type AccessLevel = 'read_only' | 'bookkeeper' | 'admin'

export interface AccessInput {
    role: string
    disabled: boolean
    /**
     * The access to the package that core resolves for the user. `shared` is a guest with no level set: only a
     * membership of a book counts for them.
     */
    packageAccess: 'none' | 'readonly' | 'full' | 'shared'
    isBooksAdmin: boolean
    /** The role of the user in this book, if the user is a member */
    memberRole: AccessLevel | null
    defaultLevel: 'none' | 'read_only' | 'bookkeeper'
    isArchived: boolean
}

/** A guest is never an admin of a book: also with the level `full`, and also with a row that stayed from before. */
function levelOfGuest({ packageAccess, memberRole, defaultLevel }: AccessInput) {
    if (packageAccess === 'none') return null
    const ofEach = packageAccess === 'shared' ? 'none' : defaultLevel
    const grant = memberRole ?? ofEach
    if (grant === 'none') return null
    if (packageAccess === 'readonly') return 'read_only'
    return grant === 'admin' ? 'bookkeeper' : grant
}

type Right = Pick<AccessInput, 'role' | 'disabled' | 'packageAccess' | 'isBooksAdmin'>

/** An admin of the whole package: an owner, an admin, or a member with full access and a row in `admins`. */
export function isBooksAdminPerson({ role, disabled, packageAccess, isBooksAdmin }: Right) {
    if (disabled) return false
    if (role === 'owner' || role === 'admin') return true
    return role === 'member' && packageAccess === 'full' && isBooksAdmin
}

function levelOfOpenBook(input: AccessInput): AccessLevel | null {
    if (input.role === 'owner' || input.role === 'admin') return 'admin'
    // As in core: a role that is not known has the rights of a guest
    if (input.role !== 'member') return levelOfGuest(input)
    if (input.packageAccess === 'none') return null
    const grant = input.memberRole ?? input.defaultLevel
    // `readonly` gives no book that the user has no grant for, also to a books admin
    if (input.packageAccess === 'readonly') return grant === 'none' ? null : 'read_only'
    if (input.isBooksAdmin) return 'admin'
    return grant === 'none' ? null : grant
}

export const LEVEL_SOURCES = ['org_role', 'books_admin', 'member', 'default', 'package'] as const
export type LevelSource = (typeof LEVEL_SOURCES)[number]

/** Which fact gives the level that `levelInBook` gives. It says nothing when that level is null. */
export function sourceOfLevel(input: AccessInput): LevelSource {
    if (input.role === 'owner' || input.role === 'admin') return 'org_role'
    // With no level, the membership is the whole grant
    if (input.packageAccess !== 'full' && input.packageAccess !== 'shared') return 'package'
    if (isBooksAdminPerson(input)) return 'books_admin'
    return input.memberRole ? 'member' : 'default'
}

/** null: no access. An archived book gives at most `read_only`, also to its admins. */
export function levelInBook(input: AccessInput): AccessLevel | null {
    if (input.disabled) return null
    const level = levelOfOpenBook(input)
    if (level === null) return null
    return input.isArchived ? 'read_only' : level
}
