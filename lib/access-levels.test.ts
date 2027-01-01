import { describe, expect, test } from 'vitest'
import {
    accessRowControl,
    filterPeople,
    levelPlan,
    levelsFor,
    noRowSource,
    roleOptions,
} from './access-levels'

const row = {
    viewerOrgRole: 'owner',
    viewerIsBooksAdmin: true,
    viewerIsSelf: false,
    targetOrgRole: 'member',
    level: 'bookkeeper',
} as const

describe('the level control of a person', () => {
    test('is closed for an owner, an admin and the own row', () => {
        expect(accessRowControl({ ...row, targetOrgRole: 'owner' }).lockedText).toBe(
            'Organization owner'
        )
        expect(accessRowControl({ ...row, targetOrgRole: 'admin' }).lockedText).toBe(
            'Organization admin'
        )
        // A viewer who cannot read the role knows only that it is one of the two
        expect(accessRowControl({ ...row, targetOrgRole: 'manager' }).lockedText).toBe(
            'Organization owner or admin'
        )
        expect(accessRowControl({ ...row, viewerIsSelf: true }).lockedText).toBe(
            'You cannot change your own access.'
        )
    })

    test('gives a Books admin who is a member only the levels that need no core access', () => {
        const booksAdmin = { ...row, viewerOrgRole: 'member' } as const
        expect(accessRowControl(booksAdmin).options).toEqual(['bookkeeper', 'admin'])
        expect(accessRowControl({ ...booksAdmin, level: 'none' }).disabledText).toBe(
            'Ask an organization owner or admin to change this.'
        )
        expect(accessRowControl(row).options).toHaveLength(4)
    })

    test('is disabled for a person who can write no level: an admin of one book', () => {
        const bookAdmin = { ...row, viewerOrgRole: 'member', viewerIsBooksAdmin: false } as const
        expect(accessRowControl(bookAdmin)).toMatchObject({
            options: [],
            disabledText: 'Ask an organization owner or admin to change this.',
        })
    })
})

describe('the writes of a level', () => {
    const plan = { targetOrgRole: 'member', canWriteCore: true, adminRow: undefined } as const

    test('None sets the core access and takes away the Books admin', () => {
        expect(
            levelPlan({ ...plan, level: 'none', coreRow: undefined, adminRow: { id: 'a' } })
        ).toEqual([
            { table: 'org_pkg_access', op: 'insert', access: 'none' },
            { table: 'admins', op: 'delete', id: 'a' },
        ])
    })

    test('Admin keeps full access and adds the Books admin', () => {
        expect(levelPlan({ ...plan, level: 'admin', coreRow: undefined })).toEqual([
            { table: 'admins', op: 'insert' },
        ])
    })

    test('a guest has no access without a row', () => {
        expect(
            levelPlan({
                ...plan,
                level: 'read_only',
                targetOrgRole: 'guest',
                coreRow: { id: 'c', access: 'full' },
            })
        ).toEqual([{ table: 'org_pkg_access', op: 'update', id: 'c', access: 'readonly' }])
    })

    test('a person who cannot read the rows of core writes none', () => {
        expect(
            levelPlan({
                ...plan,
                level: 'admin',
                targetOrgRole: 'guest',
                canWriteCore: false,
                coreRow: undefined,
            })
        ).toEqual([{ table: 'admins', op: 'insert' }])
    })
})

describe('the choices for a guest', () => {
    const guest = { ...row, targetOrgRole: 'guest' } as const

    test('offer no admin, as a level or as a role in the book', () => {
        expect(accessRowControl(guest).options).toEqual(['none', 'read_only', 'bookkeeper'])
        expect(levelsFor('guest').map(level => level.value)).not.toContain('admin')
        expect(levelsFor('member').map(level => level.value)).toContain('admin')
        const values = (orgRole: 'guest' | 'member') =>
            roleOptions({ ...facts, orgRole }).map(option => option.value)
        expect(values('guest')).toEqual(['default', 'read_only', 'bookkeeper'])
        expect(values('member')).toContain('admin')
    })

    test('give a Books admin who is a member nothing to change', () => {
        expect(accessRowControl({ ...guest, viewerOrgRole: 'member' })).toMatchObject({
            options: [],
            disabledText: 'Ask an organization owner or admin to change this.',
        })
    })

    // The row of a member who became a guest: the choice must show it, and not offer it anew
    test('name a role admin that stayed, with no effect', () => {
        const options = roleOptions({ ...facts, orgRole: 'guest', memberRole: 'admin' })
        expect(options.at(-1)).toEqual({ value: 'admin', label: 'Admin (no effect for a guest)' })
    })

    const facts = {
        orgRole: 'member',
        coreAccess: undefined,
        canReadCore: true,
        source: null,
        memberRole: undefined,
        defaultLevel: 'bookkeeper',
    } as const

    // A Books admin who is a member reads no row of core: the row of the access says where the level comes from
    test('name the default of the book for a viewer who reads no row of core', () => {
        const first = (change: Partial<Parameters<typeof roleOptions>[0]>) =>
            roleOptions({ ...facts, orgRole: 'guest', canReadCore: false, ...change })[0]?.label
        expect(first({ source: 'default' })).toBe('Book default (Bookkeeper)')
        expect(first({})).toBe('No role in this book')
        expect(first({ source: 'member', memberRole: 'read_only' })).toBe(
            'No role (default can apply)'
        )
        expect(first({ memberRole: 'read_only', defaultLevel: 'none' })).toBe(
            'No role in this book'
        )
    })

    test('say for a guest that the level is of all books', () => {
        expect(accessRowControl(guest).hint).toBe(
            'For all books: Bookkeeper and Read-only also open each book with a default access, Read-only allows no changes, and None closes all. For one book only, use Role in this book.'
        )
        expect(accessRowControl(row).hint).toBeNull()
        expect(accessRowControl({ ...guest, viewerOrgRole: 'member' }).hint).toBeNull()
    })

    test('name the default of the book only when it counts', () => {
        const first = (change: Partial<Parameters<typeof roleOptions>[0]>) =>
            roleOptions({ ...facts, ...change })[0]?.label
        expect(first({})).toBe('Book default (Bookkeeper)')
        expect(first({ orgRole: 'guest' })).toBe('No role in this book')
        expect(first({ orgRole: 'guest', coreAccess: 'full' })).toBe('Book default (Bookkeeper)')
    })

    test('write the level None for a guest with no row of core', () => {
        expect(
            levelPlan({
                level: 'none',
                targetOrgRole: 'guest',
                canWriteCore: true,
                coreRow: undefined,
                adminRow: undefined,
            })
        ).toEqual([{ table: 'org_pkg_access', op: 'insert', access: 'none' }])
    })
})

test('the source for a person who has no access', () => {
    const plain = {
        orgRole: 'member',
        coreAccess: undefined,
        canReadCore: false,
        memberRole: undefined,
        defaultLevel: 'none',
    } as const
    // The book gives a level, so only core takes it away
    expect(noRowSource({ ...plain, defaultLevel: 'bookkeeper' })).toBe('package')
    expect(noRowSource({ ...plain, memberRole: 'read_only' })).toBe('package')
    // Neither the book nor an unreadable row of core says
    expect(noRowSource(plain)).toBe(null)
    expect(noRowSource({ ...plain, canReadCore: true })).toBe('default')
    expect(noRowSource({ ...plain, canReadCore: true, orgRole: 'guest' })).toBe('package')
})

test('the search finds a person by name or email', () => {
    const people = [
        { name: 'Ann', email: 'a@x.org' },
        { name: 'Bo', email: 'bo@y.org' },
    ]
    expect(filterPeople(people, ' Y.OR ').map(p => p.name)).toEqual(['Bo'])
    expect(filterPeople(people, '')).toHaveLength(2)
})
