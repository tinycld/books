import { describe, expect, test } from 'vitest'
import {
    accessRowControl,
    filterPeople,
    knownSource,
    levelPlan,
    levelSource,
} from './access-levels'

const row = {
    viewerOrgRole: 'owner',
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
})

describe('the writes of a level', () => {
    test('None sets the core access and takes away the Books admin', () => {
        const plan = levelPlan({
            level: 'none',
            targetOrgRole: 'member',
            coreRow: undefined,
            adminRow: { id: 'a' },
        })
        expect(plan).toEqual([
            { table: 'org_pkg_access', op: 'insert', access: 'none' },
            { table: 'admins', op: 'delete', id: 'a' },
        ])
    })

    test('Admin keeps full access and adds the Books admin', () => {
        const plan = levelPlan({
            level: 'admin',
            targetOrgRole: 'member',
            coreRow: undefined,
            adminRow: undefined,
        })
        expect(plan).toEqual([{ table: 'admins', op: 'insert' }])
    })

    test('a guest has no access without a row', () => {
        const plan = levelPlan({
            level: 'read_only',
            targetOrgRole: 'guest',
            coreRow: { id: 'c', access: 'full' },
            adminRow: undefined,
        })
        expect(plan).toEqual([
            { table: 'org_pkg_access', op: 'update', id: 'c', access: 'readonly' },
        ])
    })
})

test('the source of a level', () => {
    const member = {
        orgRole: 'member',
        coreAccess: undefined,
        isBooksAdmin: false,
        memberRole: undefined,
    } as const
    expect(levelSource(member)).toBe('book-default')
    expect(levelSource({ ...member, memberRole: 'admin' })).toBe('book-role')
    expect(levelSource({ ...member, isBooksAdmin: true })).toBe('books-admin')
    expect(levelSource({ ...member, coreAccess: 'readonly' })).toBe('core-access')
    expect(levelSource({ ...member, orgRole: 'owner' })).toBe('org-role')
})

test('the search finds a person by name or email', () => {
    const people = [
        { name: 'Ann', email: 'a@x.org' },
        { name: 'Bo', email: 'bo@y.org' },
    ]
    expect(filterPeople(people, ' Y.OR ').map(p => p.name)).toEqual(['Bo'])
    expect(filterPeople(people, '')).toHaveLength(2)
})

test('the source is not known when the access of core is not readable and can change the answer', () => {
    const plain = {
        orgRole: 'member',
        coreAccess: undefined,
        canReadCore: false,
        isBooksAdmin: false,
        memberRole: undefined,
        defaultLevel: 'bookkeeper',
        level: 'bookkeeper',
    } as const
    // Only full access of core gives these
    expect(knownSource(plain)).toBe('book-default')
    expect(knownSource({ ...plain, memberRole: 'admin', level: 'admin' })).toBe('book-role')
    expect(knownSource({ ...plain, isBooksAdmin: true, level: 'admin' })).toBe('books-admin')
    // The grant in the book is more than the level: only core lowers it
    expect(knownSource({ ...plain, level: 'read_only' })).toBe('core-access')
    // A read-only or a missing access of core gives the level that the book gives too
    expect(knownSource({ ...plain, memberRole: 'read_only', level: 'read_only' })).toBe(null)
    expect(knownSource({ ...plain, defaultLevel: 'read_only', level: 'read_only' })).toBe(null)
    expect(knownSource({ ...plain, defaultLevel: 'none', level: 'none' })).toBe(null)
    // With a grant in the book, only core takes it away
    expect(knownSource({ ...plain, level: 'none' })).toBe('core-access')
    expect(knownSource({ ...plain, orgRole: 'admin', level: 'admin' })).toBe('org-role')
    // A person who reads the rows of core knows each source
    expect(
        knownSource({ ...plain, canReadCore: true, coreAccess: 'readonly', level: 'read_only' })
    ).toBe('core-access')
})
