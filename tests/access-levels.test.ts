import { describe, expect, it } from 'vitest'
import {
    ACCESS_LEVELS,
    ARCHIVED_LEVEL_TEXT,
    accessRowControl,
    filterPeople,
    isRoleSelectDisabled,
    levelPlan,
    levelSource,
    levelWrites,
    resolvedLevel,
    sourceLabel,
} from '../tinycld/books/lib/access-levels'

describe('ACCESS_LEVELS', () => {
    it('lists the four levels in order with their descriptions', () => {
        expect(ACCESS_LEVELS.map(l => l.value)).toEqual([
            'none',
            'read_only',
            'bookkeeper',
            'admin',
        ])
        expect(ACCESS_LEVELS.map(l => l.description)).toEqual([
            'Cannot open Books.',
            'Can see everything and change nothing.',
            'Can enter and post entries and manage accounts. Cannot change settings.',
            'Everything a bookkeeper can do, plus settings, access, and close-date overrides.',
        ])
    })
})

describe('levelWrites', () => {
    it('maps each level to a core access and an admin row', () => {
        expect(levelWrites('none')).toEqual({ access: 'none', adminRow: false })
        expect(levelWrites('read_only')).toEqual({ access: 'readonly', adminRow: false })
        expect(levelWrites('bookkeeper')).toEqual({ access: 'full', adminRow: false })
        expect(levelWrites('admin')).toEqual({ access: 'full', adminRow: true })
    })
})

describe('accessRowControl', () => {
    const base = {
        viewerOrgRole: 'owner',
        viewerIsSelf: false,
        targetOrgRole: 'member',
        level: 'bookkeeper',
        archived: false,
    } as const
    const ALL = ['none', 'read_only', 'bookkeeper', 'admin']

    it('locks an org owner or admin target, even on the viewer own row', () => {
        const owner = accessRowControl({ ...base, targetOrgRole: 'owner', viewerIsSelf: true })
        expect(owner).toEqual({ lockedText: 'Organization owner', options: [], disabledText: null })
        const admin = accessRowControl({ ...base, targetOrgRole: 'admin' })
        expect(admin).toEqual({ lockedText: 'Organization admin', options: [], disabledText: null })
    })

    it('locks the viewer own row', () => {
        expect(accessRowControl({ ...base, viewerIsSelf: true })).toEqual({
            lockedText: 'You cannot change your own access.',
            options: [],
            disabledText: null,
        })
    })

    it('gives an org owner or admin viewer all four levels', () => {
        for (const viewerOrgRole of ['owner', 'admin'] as const) {
            expect(accessRowControl({ ...base, viewerOrgRole })).toEqual({
                lockedText: null,
                options: ALL,
                disabledText: null,
            })
        }
    })

    it('limits a Books admin by grant to bookkeeper and admin', () => {
        const viewer = { ...base, viewerOrgRole: 'member' } as const
        for (const level of ['bookkeeper', 'admin'] as const) {
            expect(accessRowControl({ ...viewer, level })).toEqual({
                lockedText: null,
                options: ['bookkeeper', 'admin'],
                disabledText: null,
            })
        }
        for (const level of ['none', 'read_only'] as const) {
            expect(accessRowControl({ ...viewer, level })).toEqual({
                lockedText: null,
                options: [],
                disabledText: 'Ask an organization owner or admin to change this.',
            })
        }
    })

    // The row shows the level the archive caps, so a level chosen there would never show.
    it('disables the level in an archived book for every viewer, after the locks', () => {
        for (const viewerOrgRole of ['owner', 'member'] as const) {
            expect(accessRowControl({ ...base, viewerOrgRole, archived: true })).toEqual({
                lockedText: null,
                options: [],
                disabledText: ARCHIVED_LEVEL_TEXT,
            })
        }
        const owner = accessRowControl({ ...base, targetOrgRole: 'owner', archived: true })
        expect(owner.lockedText).toBe('Organization owner')
    })
})

describe('levelPlan', () => {
    const u = 'user1'
    const plan = (
        level: 'none' | 'read_only' | 'bookkeeper' | 'admin',
        targetOrgRole: 'owner' | 'admin' | 'member' | 'guest',
        coreRow: { id: string; access: 'none' | 'readonly' | 'full' } | undefined,
        adminRow: { id: string } | undefined
    ) => levelPlan({ userId: u, level, targetOrgRole, coreRow, adminRow })

    it('inserts a none core row for a member with no core row', () => {
        expect(plan('none', 'member', undefined, undefined)).toEqual([
            { table: 'org_pkg_access', op: 'insert', access: 'none' },
        ])
    })

    it('updates the core row to readonly', () => {
        expect(plan('read_only', 'member', { id: 'c1', access: 'full' }, undefined)).toEqual([
            { table: 'org_pkg_access', op: 'update', id: 'c1', access: 'readonly' },
        ])
    })

    it('bookkeeper deletes only the admin row', () => {
        expect(plan('bookkeeper', 'member', { id: 'c1', access: 'full' }, { id: 'a1' })).toEqual([
            { table: 'books_admins', op: 'delete', id: 'a1' },
        ])
    })

    it('admin inserts only the admin row when core is already full', () => {
        expect(plan('admin', 'member', { id: 'c1', access: 'full' }, undefined)).toEqual([
            { table: 'books_admins', op: 'insert' },
        ])
    })

    it('admin over a readonly core row updates it then inserts the admin row', () => {
        expect(plan('admin', 'member', { id: 'c1', access: 'readonly' }, undefined)).toEqual([
            { table: 'org_pkg_access', op: 'update', id: 'c1', access: 'full' },
            { table: 'books_admins', op: 'insert' },
        ])
    })

    it('treats an absent core row as none for a guest and full for others', () => {
        expect(plan('bookkeeper', 'guest', undefined, undefined)).toEqual([
            { table: 'org_pkg_access', op: 'insert', access: 'full' },
        ])
        expect(plan('bookkeeper', 'member', undefined, undefined)).toEqual([])
    })
})

describe('filterPeople', () => {
    const people = [
        { name: 'Maya Ruiz', email: 'maya@hartwell.example' },
        { name: 'Lee Kim', email: 'LEE@other.example' },
    ]

    it('matches name and email case-insensitively with trimmed text', () => {
        expect(filterPeople(people, '  MAYA ')).toEqual([people[0]])
        expect(filterPeople(people, 'lee@other')).toEqual([people[1]])
        expect(filterPeople(people, 'zzz')).toEqual([])
    })

    it('returns every row for blank text', () => {
        expect(filterPeople(people, '')).toEqual(people)
        expect(filterPeople(people, '   ')).toEqual(people)
    })
})

describe('levelSource', () => {
    const base = {
        orgRole: 'member',
        coreAccess: 'full',
        isBooksAdmin: false,
        memberRole: undefined,
        defaultLevel: 'bookkeeper',
    } as const
    it.each([
        [{ orgRole: 'owner' }, 'org-role'],
        [{ coreAccess: 'none' }, 'core-access'],
        [{ coreAccess: 'readonly' }, 'core-access'],
        [{ isBooksAdmin: true }, 'books-admin'],
        [{ memberRole: 'read_only' }, 'book-role'],
        [{}, 'book-default'],
    ] as const)('%o → %s', (change, source) =>
        expect(levelSource({ ...base, ...change })).toBe(source))

    it('reads an absent core row as none for a guest and full for others', () => {
        expect(levelSource({ ...base, orgRole: 'guest', coreAccess: undefined })).toBe(
            'core-access'
        )
        expect(levelSource({ ...base, coreAccess: undefined })).toBe('book-default')
    })

    it('labels each source', () => {
        const sources = [
            'org-role',
            'core-access',
            'books-admin',
            'book-role',
            'book-default',
        ] as const
        expect(sources.map(sourceLabel)).toEqual([
            'Organization role',
            'Core access',
            'Books admin',
            'Role in this book',
            'Book default',
        ])
    })
})

describe('isRoleSelectDisabled', () => {
    const base = { source: 'book-default', isSelf: false, isPending: false } as const
    it.each([
        [{}, false],
        [{ source: 'book-role' }, false],
        [{ source: 'core-access' }, false],
        [{ source: 'org-role' }, true],
        [{ source: 'books-admin' }, true],
        [{ isSelf: true }, true],
        [{ isPending: true }, true],
    ] as const)('%o → %s', (change, disabled) =>
        expect(isRoleSelectDisabled({ ...base, ...change })).toBe(disabled))
})

describe('resolvedLevel', () => {
    const base = {
        orgRole: 'member',
        coreAccess: 'full',
        isBooksAdmin: false,
        memberRole: undefined,
        defaultLevel: 'bookkeeper',
        archived: false,
    } as const
    it.each([
        [{ orgRole: 'admin' }, 'admin'],
        [{ coreAccess: 'none', memberRole: 'admin' }, 'none'],
        [{ coreAccess: 'readonly', memberRole: 'admin' }, 'read_only'],
        [{ coreAccess: 'readonly', defaultLevel: 'none' }, 'none'],
        [{ isBooksAdmin: true, memberRole: 'read_only' }, 'admin'],
        [{ memberRole: 'read_only' }, 'read_only'],
        [{ defaultLevel: 'none' }, 'none'],
        [{}, 'bookkeeper'],
        [{ archived: true, memberRole: 'admin' }, 'read_only'],
        [{ archived: true, defaultLevel: 'none' }, 'none'],
    ] as const)('%o → %s', (change, level) =>
        expect(resolvedLevel({ ...base, ...change })).toBe(level))
})
