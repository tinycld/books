import { usePackage } from '@ferrobase/client/react'
import { eq } from '@tanstack/db'
import { materialize, useLiveQuery } from '@tanstack/react-db'
import { useAuth } from '@tinycld/core/client/lib/auth'
import { log } from '@tinycld/core/client/lib/logger'
import { useCurrentRole } from '@tinycld/core/client/lib/use-current-role'
import { useUsers } from '@tinycld/core/client/lib/use-users'
import coreSchema from '@tinycld/core/schema'
import type { BooksLevel } from '../lib/access-levels'
import { reloadCrashed } from '../lib/reload-crashed'
import schema from '../schema'

/** Each person, with the rows that give the level in the book `bookId`. */
export function useAccessPeople(bookId: string) {
    const users = useUsers()
    const books = usePackage('books')
    const members = books.collection(schema.book_members)
    const admins = books.collection(schema.admins)
    const access = books.collection(schema.book_access)
    const coreRows = usePackage('core').collection(coreSchema.org_pkg_access)
    const viewerId = useAuth().user.id
    const { role: viewerOrgRole } = useCurrentRole()

    const { data, isReady, isLoadingError, isCrashed, collection } = useLiveQuery({
        queryKey: ['books-access-people', bookId],
        query: q =>
            q.from({ user: users }).select(({ user }) => ({
                ...user,
                member: materialize(
                    q
                        .from({ member: members })
                        .where(({ member }) => eq(member.user, user.id))
                        .where(({ member }) => eq(member.book, bookId))
                        .findOne()
                ),
                access: materialize(
                    q
                        .from({ row: access })
                        .where(({ row }) => eq(row.user, user.id))
                        .where(({ row }) => eq(row.book, bookId))
                        .findOne()
                ),
                admin: materialize(
                    q
                        .from({ admin: admins })
                        .where(({ admin }) => eq(admin.user, user.id))
                        .findOne()
                ),
                core: materialize(
                    q
                        .from({ core: coreRows })
                        .where(({ core }) => eq(core.user, user.id))
                        .where(({ core }) => eq(core.pkg, 'books'))
                        .findOne()
                ),
            })),
    })
    const people = (data ?? [])
        .filter(person => !person.disabled)
        .map(person => ({
            id: person.id,
            name: person.name || person.email || '',
            email: person.email ?? '',
            orgRole: person.role ?? 'member',
            level: (person.access?.level ?? 'none') as BooksLevel,
            member: person.member,
            admin: person.admin,
            core: person.core,
        }))
        .sort((a, b) => a.name.localeCompare(b.name))

    return {
        people,
        viewerId,
        viewerOrgRole: viewerOrgRole ?? 'member',
        isReady,
        isError: isLoadingError || isCrashed,
        retry: () => {
            reloadCrashed(users, collection).catch(error => log.error('books.access', error))
        },
    }
}

export type AccessPerson = ReturnType<typeof useAccessPeople>['people'][number]
