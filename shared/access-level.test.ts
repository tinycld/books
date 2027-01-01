import { describe, expect, it } from 'vitest'
import { type AccessInput, type AccessLevel, levelInBook } from './access-level'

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
    ['a guest with no grant in an open book', { role: 'guest', packageAccess: 'none' }, null],
    ['a guest with full access', { role: 'guest' }, 'bookkeeper'],
    ['a guest with readonly access', { role: 'guest', packageAccess: 'readonly' }, 'read_only'],
    ['a guest who is a books admin', { role: 'guest', isBooksAdmin: true }, 'admin'],
    [
        'a guest books admin with no package access',
        { role: 'guest', packageAccess: 'none', isBooksAdmin: true },
        null,
    ],
]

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
