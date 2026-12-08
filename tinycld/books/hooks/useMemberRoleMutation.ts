import { log } from '@tinycld/core/lib/logger'
import { performMutations, useMutation } from '@tinycld/core/lib/mutations'
import { useStore } from '@tinycld/core/lib/pocketbase'
import { newRecordId } from 'pbtsdb/core'
import type { BooksLevel } from '../lib/access'
import { type CoreAccess, type MemberRole, type OrgRole, resolvedLevel } from '../lib/access-levels'
import { messageOnlyRefusal, writeRefusalText } from '../lib/refusal'
import { useBook } from './useBook'

const RELOAD_FAILED_MESSAGE =
    'Role saved, but the list could not refresh. Reload to see the change.'

export type RoleChoice = MemberRole | 'default'

type Person = {
    id: string
    accessId: string
    orgRole: OrgRole
    level: BooksLevel
    coreAccess: CoreAccess | undefined
    isBooksAdmin: boolean
    memberId: string | undefined
    memberRole: MemberRole | undefined
}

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
            // As in useAccessMutation: books_access's change signal is coalesced, so the row
            // reloads here to show the new level at once, and a reload cut short by a concurrent
            // sync run (no data) gets one more try.
            const level = resolvedLevel({
                orgRole: person.orgRole,
                coreAccess: person.coreAccess,
                isBooksAdmin: person.isBooksAdmin,
                memberRole: choice === 'default' ? undefined : choice,
                defaultLevel: book.default_level,
                archived: book.archived,
            })
            let reloadFailure: unknown = null
            try {
                await accessCollection.reload()
                if (!failure && accessCollection.get(person.accessId)?.level !== level) {
                    await accessCollection.reload()
                    if (accessCollection.get(person.accessId)?.level !== level) {
                        reloadFailure = new Error(
                            'books_access reload did not return the level of the saved role'
                        )
                    }
                }
            } catch (error) {
                reloadFailure = error
            }
            if (reloadFailure) log.error('books.access', reloadFailure)
            if (failure) throw failure.error
            return { reloadFailed: reloadFailure !== null, level }
        },
        // A refusal shows on the row; the default handler would add a toast and a Sentry
        // event for an expected one.
        onError: error => {
            if (messageOnlyRefusal(error) === null) log.error('books.access', error)
        },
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
