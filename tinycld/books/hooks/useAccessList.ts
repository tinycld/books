import { and, eq } from '@tanstack/db'
import { useLiveQuery } from '@tanstack/react-db'
import { useAuth } from '@tinycld/core/lib/auth'
import { log } from '@tinycld/core/lib/logger'
import { useStore } from '@tinycld/core/lib/pocketbase'
import { recoverLiveQueries } from '@tinycld/core/lib/recover-live-queries'
import { materialize } from 'pbtsdb'
import { useMemo } from 'react'
import type { BooksLevel } from '../lib/access'
import type { OrgRole } from '../lib/access-levels'
import { bookKey, inBook } from '../lib/book-query'
import { useBookId } from './useBook'

export type AccessPerson = NonNullable<ReturnType<typeof useAccessList>['people']>[number]

export function useAccessList() {
    const [accessCollection, usersCollection, membersCollection, coreCollection, adminsCollection] =
        useStore('books_access', 'users', 'books_book_members', 'org_pkg_access', 'books_admins')
    const { user } = useAuth()

    const bookId = useBookId()

    // books_access holds one row per (user, book) and its id joins the two, so a person
    // is the row of this book and is keyed by the user. The rows the level is resolved from
    // come along, so each row can say where its level comes from.
    const accessQuery = useLiveQuery({
        query: query =>
            query
                .from({ access: accessCollection })
                .where(({ access }) => inBook(access.book, bookId))
                .select(({ access }) => ({
                    id: access.user,
                    accessId: access.id,
                    level: access.level,
                    person: materialize(
                        query
                            .from({ u: usersCollection })
                            .where(({ u }) => eq(u.id, access.user))
                            .findOne()
                    ),
                    member: materialize(
                        query
                            .from({ m: membersCollection })
                            .where(({ m }) => and(eq(m.user, access.user), inBook(m.book, bookId)))
                            .findOne()
                    ),
                    core: materialize(
                        query
                            .from({ core: coreCollection })
                            .where(({ core }) =>
                                and(eq(core.user, access.user), eq(core.pkg, 'books'))
                            )
                            .findOne()
                    ),
                    booksAdmin: materialize(
                        query
                            .from({ admin: adminsCollection })
                            .where(({ admin }) => eq(admin.user, access.user))
                            .findOne()
                    ),
                })),
        queryKey: bookKey(bookId, 'books', 'access-list'),
    })

    // A separate query from useCurrentRole's, so retryLoad can restart it; a failed users load shows as an error.
    const viewerQuery = useLiveQuery({
        query: query =>
            user?.id
                ? query
                      .from({ u: usersCollection })
                      .where(({ u }) => eq(u.id, user.id))
                      .findOne()
                : null,
        queryKey: ['books', 'access-viewer', user?.id ?? ''],
    })
    const role = viewerQuery.data?.role

    // The type system only resolves a materialized row after the query, so the related fields flatten here.
    const people = useMemo(
        () =>
            accessQuery.data
                ?.map(({ id, accessId, level, person, member, core, booksAdmin }) => ({
                    id,
                    accessId,
                    name: person?.name ?? '',
                    email: person?.email ?? '',
                    avatar: person?.avatar,
                    orgRole: (person?.role ?? 'guest') as OrgRole,
                    level: level as BooksLevel,
                    memberId: member?.id,
                    memberRole: member?.role,
                    coreAccess: core?.access,
                    isBooksAdmin: booksAdmin !== undefined,
                }))
                .sort((a, b) => a.name.localeCompare(b.name)),
        [accessQuery.data]
    )

    const retryLoad = () => {
        void recoverLiveQueries({
            queries: [viewerQuery.collection, accessQuery.collection],
            sources: [
                accessCollection,
                usersCollection,
                membersCollection,
                coreCollection,
                adminsCollection,
            ],
            onError: error => log.error('books.access', error),
        })
    }

    return {
        people,
        isReady: accessQuery.isReady && viewerQuery.isReady,
        hasLoadError: accessQuery.isError || viewerQuery.isError,
        retryLoad,
        viewerOrgRole: (role ?? 'guest') as OrgRole,
        viewerId: user?.id ?? '',
    }
}
