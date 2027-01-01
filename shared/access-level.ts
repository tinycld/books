export type AccessLevel = 'read_only' | 'bookkeeper' | 'admin'

export interface AccessInput {
    role: string
    disabled: boolean
    /** The access to the package that core resolves for the user */
    packageAccess: 'none' | 'readonly' | 'full'
    isBooksAdmin: boolean
    /** The role of the user in this book, if the user is a member */
    memberRole: AccessLevel | null
    defaultLevel: 'none' | 'read_only' | 'bookkeeper'
    isArchived: boolean
}

function levelOfOpenBook(input: AccessInput): AccessLevel | null {
    if (input.role === 'owner' || input.role === 'admin') return 'admin'
    if (input.packageAccess === 'none') return null
    const grant = input.memberRole ?? input.defaultLevel
    // `readonly` gives no book that the user has no grant for, also to a books admin
    if (input.packageAccess === 'readonly') return grant === 'none' ? null : 'read_only'
    if (input.isBooksAdmin) return 'admin'
    return grant === 'none' ? null : grant
}

/** null: no access. An archived book gives at most `read_only`, also to its admins. */
export function levelInBook(input: AccessInput): AccessLevel | null {
    if (input.disabled) return null
    const level = levelOfOpenBook(input)
    if (level === null) return null
    return input.isArchived ? 'read_only' : level
}
