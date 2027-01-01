import { describe, expect, it } from 'vitest'
import {
    type AccessInput,
    type AccessLevel,
    isBooksAdminPerson,
    levelInBook,
    sourceOfLevel,
} from './access-level'

const MEMBER: AccessInput = {
    role: 'member',
    disabled: false,
    packageAccess: 'full',
    isBooksAdmin: false,
    memberRole: null,
    defaultLevel: 'bookkeeper',
    isArchived: false,
}

type Case = [string, Partial<AccessInput>, AccessLevel | null]

// `packageAccess` is the resolved access of core: a guest with no grant has `none`, each other user `full`
const CASES: Case[] = [
    ['an owner in a private book', { role: 'owner', defaultLevel: 'none' }, 'admin'],
    ['an org admin', { role: 'admin' }, 'admin'],
    ['an org admin with no package access', { role: 'admin', packageAccess: 'none' }, 'admin'],
    ['a member of an open book', {}, 'bookkeeper'],
    ['a member of a read-only book', { defaultLevel: 'read_only' }, 'read_only'],
    ['a member of a private book', { defaultLevel: 'none' }, null],
    [
        'a member with a read_only row in a private book',
        { defaultLevel: 'none', memberRole: 'read_only' },
        'read_only',
    ],
    ['a member row goes before the default of the book', { memberRole: 'read_only' }, 'read_only'],
    [
        'a member with an admin row in a read-only book',
        { defaultLevel: 'read_only', memberRole: 'admin' },
        'admin',
    ],
    ['a books admin in a private book', { isBooksAdmin: true, defaultLevel: 'none' }, 'admin'],
    [
        'a books admin goes before the member row',
        { isBooksAdmin: true, memberRole: 'read_only' },
        'admin',
    ],
    ['readonly access in an open book', { packageAccess: 'readonly' }, 'read_only'],
    [
        'readonly access limits an admin row',
        { packageAccess: 'readonly', defaultLevel: 'none', memberRole: 'admin' },
        'read_only',
    ],
    [
        'readonly access in a private book with no row',
        { packageAccess: 'readonly', defaultLevel: 'none' },
        null,
    ],
    [
        'readonly access limits a books admin',
        { packageAccess: 'readonly', isBooksAdmin: true },
        'read_only',
    ],
    [
        'readonly access gives a books admin no private book',
        { packageAccess: 'readonly', isBooksAdmin: true, defaultLevel: 'none' },
        null,
    ],
    ['no package access, with an admin row', { packageAccess: 'none', memberRole: 'admin' }, null],
]

const guest = (change: Partial<AccessInput>) => ({ role: 'guest', ...change })
// A guest with no level set in Books: core calls this `shared`
const shared = (change: Partial<AccessInput>) => guest({ packageAccess: 'shared', ...change })
const readonly = (change: Partial<AccessInput>) => guest({ packageAccess: 'readonly', ...change })
const closed = (change: Partial<AccessInput>) => guest({ packageAccess: 'none', ...change })

// Each case of a guest that gives less than for a member has its control above or below
const GUEST_CASES: Case[] = [
    // No level: only the membership of the book counts
    ['no level, no membership, open book', shared({}), null],
    ['no level, no membership, read-only book', shared({ defaultLevel: 'read_only' }), null],
    [
        'no level, a read_only member',
        shared({ defaultLevel: 'none', memberRole: 'read_only' }),
        'read_only',
    ],
    [
        'no level, a read_only member of an open book',
        shared({ memberRole: 'read_only' }),
        'read_only',
    ],
    [
        'no level, a bookkeeper member',
        shared({ defaultLevel: 'none', memberRole: 'bookkeeper' }),
        'bookkeeper',
    ],
    ['no level, an admin member', shared({ memberRole: 'admin' }), 'bookkeeper'],
    ['no level, an admins row, no membership', shared({ isBooksAdmin: true }), null],
    [
        'no level, an admins row and a membership',
        shared({ isBooksAdmin: true, memberRole: 'read_only' }),
        'read_only',
    ],
    // `full`: the default of the book counts too, and the cap stays
    ['full, no membership, open book', guest({}), 'bookkeeper'],
    ['full, no membership, read-only book', guest({ defaultLevel: 'read_only' }), 'read_only'],
    ['full, no membership, private book', guest({ defaultLevel: 'none' }), null],
    ['full, a read_only member', guest({ memberRole: 'read_only' }), 'read_only'],
    ['full, an admin member', guest({ memberRole: 'admin' }), 'bookkeeper'],
    ['full, an admins row, open book', guest({ isBooksAdmin: true }), 'bookkeeper'],
    [
        'full, an admins row, private book',
        guest({ isBooksAdmin: true, defaultLevel: 'none' }),
        null,
    ],
    // `readonly` and `none` as for each person
    ['readonly, an admin member', readonly({ memberRole: 'admin' }), 'read_only'],
    ['readonly, no membership, open book', readonly({}), 'read_only'],
    [
        'readonly, an admins row, private book',
        readonly({ isBooksAdmin: true, defaultLevel: 'none' }),
        null,
    ],
    ['none, an admin member', closed({ memberRole: 'admin' }), null],
    ['none, an admins row', closed({ isBooksAdmin: true }), null],
]

describe('a guest in a book', () => {
    it.each(GUEST_CASES)('%s', (_name, change, level) => {
        expect(levelInBook({ ...MEMBER, ...change })).toBe(level)
        expect(levelInBook({ ...MEMBER, ...change, isArchived: true })).toBe(level && 'read_only')
    })

    // As in core: a role that is not known has the rights of a guest
    it.each<Case>([
        ['open book, no membership', { role: 'vendor', packageAccess: 'shared' }, null],
        ['an admin member', { role: 'vendor', memberRole: 'admin' }, 'bookkeeper'],
        [
            'an admins row, private book',
            { role: 'vendor', isBooksAdmin: true, defaultLevel: 'none' },
            null,
        ],
    ])('a role that is not known, %s', (_name, change, level) => {
        const input = { ...MEMBER, ...change }
        expect(levelInBook(input)).toBe(level)
        expect(isBooksAdminPerson(input)).toBe(false)
    })

    it.each<[string, Partial<AccessInput>, string]>([
        ['a member with no level', shared({ memberRole: 'admin' }), 'member'],
        ['full with no membership', guest({}), 'default'],
        ['full with an admins row and no membership', guest({ isBooksAdmin: true }), 'default'],
        ['full with an admin member', guest({ memberRole: 'admin' }), 'member'],
        ['readonly', readonly({ memberRole: 'admin' }), 'package'],
    ])('the source of the level: %s', (_name, change, source) => {
        expect(sourceOfLevel({ ...MEMBER, ...change })).toBe(source)
    })

    it.each<[string, Partial<AccessInput>, boolean]>([
        ['a guest with full access and a row in admins', guest({}), false],
        ['a guest with no level and a row in admins', shared({}), false],
        ['a member with full access and a row in admins', {}, true],
        ['a member with readonly access and a row in admins', { packageAccess: 'readonly' }, false],
    ])('the right of a Books admin: %s', (_name, change, right) => {
        expect(isBooksAdminPerson({ ...MEMBER, ...change, isBooksAdmin: true })).toBe(right)
    })
})

describe('levelInBook', () => {
    it.each(CASES)('%s', (_name, change, level) => {
        expect(levelInBook({ ...MEMBER, ...change })).toBe(level)
    })

    it.each(['owner', 'admin', 'member'])('a disabled %s has no level', role => {
        const input = { ...MEMBER, role, isBooksAdmin: true, memberRole: 'admin' as const }
        expect(levelInBook({ ...input, disabled: true })).toBeNull()
    })

    it.each<Case>([
        ['its owner', { role: 'owner' }, 'read_only'],
        ['its admin', { memberRole: 'admin' }, 'read_only'],
        ['a books admin', { isBooksAdmin: true }, 'read_only'],
        ['a bookkeeper', {}, 'read_only'],
        ['a reader', { memberRole: 'read_only' }, 'read_only'],
        ['a user with no access', { defaultLevel: 'none' }, null],
    ])('an archived book gives read_only at most to %s', (_name, change, level) => {
        expect(levelInBook({ ...MEMBER, ...change, isArchived: true })).toBe(level)
    })
})
