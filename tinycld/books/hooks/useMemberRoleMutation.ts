import { performMutations, useMutation } from '@tinycld/core/lib/mutations'
import { useStore } from '@tinycld/core/lib/pocketbase'
import { newRecordId } from 'pbtsdb/core'
import { type MemberRole, resolvedLevel } from '../lib/access-levels'
import { logUnlessRefusal, reloadAccessRow } from '../lib/access-reload'
import { writeRefusalText } from '../lib/refusal'
import type { AccessPerson } from './useAccessList'
import { useBook } from './useBook'

const RELOAD_FAILED_MESSAGE =
    'Role saved, but the list could not refresh. Reload to see the change.'

export type RoleChoice = MemberRole | 'default'

type Person = Pick<
    AccessPerson,
    | 'id'
    | 'accessId'
    | 'orgRole'
    | 'level'
    | 'coreAccess'
    | 'isBooksAdmin'
    | 'memberId'
    | 'memberRole'
>

// Sets the person's role in the current book: a books_book_members row, or none for the
// book's default level.
export function useMemberRoleMutation(person: Person) {
    const [membersCollection, accessCollection] = useStore('books_book_members', 'books_access')
    const book = useBook()

    const mutation = useMutation({
        mutationFn: async (choice: RoleChoice) => {
            let failure: { error: unknown } | null = null
            try {
                await performMutations(function* () {
                    if (choice === 'default') {
                        if (person.memberId) yield membersCollection.delete(person.memberId)
                    } else if (person.memberId) {
                        yield membersCollection.update(person.memberId, draft => {
                            draft.role = choice
                        })
                    } else {
                        yield membersCollection.insert({
                            id: newRecordId(),
                            book: book.id,
                            user: person.id,
                            role: choice,
                        })
                    }
                })
            } catch (error) {
                failure = { error }
            }
            const level = resolvedLevel({
                orgRole: person.orgRole,
                coreAccess: person.coreAccess,
                isBooksAdmin: person.isBooksAdmin,
                memberRole: choice === 'default' ? undefined : choice,
                defaultLevel: book.default_level,
                archived: book.archived,
            })
            const reloadFailure = await reloadAccessRow(
                accessCollection,
                person.accessId,
                failure ? null : level
            )
            if (failure) throw failure.error
            return { reloadFailed: reloadFailure !== null, level }
        },
        onError: logUnlessRefusal,
    })

    const savedChoice: RoleChoice = person.memberRole ?? 'default'
    // The member row is in the store at once; only the level of the books_access view waits
    // for its reload, so a failed refresh shows until the live level moves to the new one.
    const reloadFailed =
        mutation.data?.reloadFailed === true && person.level !== mutation.data.level
    const shownChoice = mutation.isPending ? (mutation.variables ?? savedChoice) : savedChoice

    const choose = (choice: RoleChoice) => {
        if (mutation.isPending || choice === shownChoice) return
        mutation.mutate(choice)
    }

    const error = mutation.error
        ? writeRefusalText(mutation.error)
        : reloadFailed
          ? RELOAD_FAILED_MESSAGE
          : null

    return { choose, shownChoice, isPending: mutation.isPending, error }
}
