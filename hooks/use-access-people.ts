import { usePackage } from '@ferrobase/client/react'
import { eq } from '@tanstack/db'
import { materialize, useLiveQuery } from '@tanstack/react-db'
import { useAuth } from '@tinycld/core/client/lib/auth'
import { log } from '@tinycld/core/client/lib/logger'
import { useCurrentRole } from '@tinycld/core/client/lib/use-current-role'
import { usePersons } from '@tinycld/core/client/lib/use-persons'
import { useUsers } from '@tinycld/core/client/lib/use-users'
import coreSchema from '@tinycld/core/schema'
import type { BooksLevel, OrgRole } from '../lib/access-levels'
import { reloadCrashed } from '../lib/reload-crashed'
import schema from '../schema'

/** A member cannot read the role of another person: the other lists and rows say what kind it is. */
function hiddenRole(isGuest: boolean, source: string | undefined): OrgRole {
    if (isGuest) return 'guest'
    return source === 'org_role' ? 'manager' : 'member'
}

/** Each person, with the rows that give the level in the book `bookId`. */
export function useAccessPeople(bookId: string) {
    const users = useUsers()
    const books = usePackage('books')
    const members = books.collection(schema.book_members)
    const admins = books.collection(schema.admins)
    const access = books.collection(schema.book_access)
    const coreRows = usePackage('core').collection(coreSchema.org_pkg_access)
    const viewerId = useAuth().user.id
    const viewer = useCurrentRole()
    // A member reads the email and the state of no other person in `users`. This list has who is not disabled, with
    // the email, and whether the person is a guest
    const persons = usePersons()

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
    const listed = new Map(persons.persons.map(person => [person.id, person]))
    const people = (data ?? [])
        .flatMap(user => {
            const person = listed.get(user.id)
            if (!person) return []
            return {
                ...user,
                name: person.name || person.email || '',
                email: person.email ?? '',
                // In the row only for the viewer, or for a viewer who is an owner or an admin
                orgRole: (user.role ?? hiddenRole(person.isGuest, user.access?.source)) as OrgRole,
                level: (user.access?.level ?? 'none') as BooksLevel,
                source: user.access?.source,
            }
        })
        .sort((a, b) => a.name.localeCompare(b.name))

    return {
        people,
        viewerId,
        viewerOrgRole: viewer.role ?? 'member',
        // The role of the viewer decides what the rows offer, so nothing shows before it is here
        isReady: isReady && viewer.isReady && persons.isReady,
        isError: isLoadingError || isCrashed || viewer.isError || persons.isError,
        retry: () => {
            persons.retry()
            void viewer.retry()
            reloadCrashed(users, collection).catch(error => log.error('books.access', error))
        },
    }
}

export type AccessPerson = ReturnType<typeof useAccessPeople>['people'][number]
