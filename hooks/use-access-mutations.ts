import { newId } from '@ferrobase/client'
import { usePackage } from '@ferrobase/client/react'
import type { FormErrorHandler } from '@tinycld/core/client/lib/errors'
import { handleMutationErrorsWithForm } from '@tinycld/core/client/lib/errors'
import { atomic, useMutation } from '@tinycld/core/client/lib/mutations'
import coreSchema from '@tinycld/core/schema'
import type { FieldValues } from 'react-hook-form'
import { type BooksLevel, type LevelWrite, levelPlan, type RoleChoice } from '../lib/access-levels'
import schema from '../schema'
import type { AccessPerson } from './use-access-people'

/** A change of the level or the role of a person. The server writes `book_access` in the same write. */
export function useAccessMutations<T extends FieldValues>(
    bookId: string,
    person: AccessPerson,
    {
        canWriteCore,
        form,
    }: {
        canWriteCore: boolean
        form: Pick<FormErrorHandler<T>, 'setError' | 'getValues'>
    }
) {
    const onError = handleMutationErrorsWithForm<T>({
        ...form,
        operation: 'books.access',
        rootMessage: true,
    })
    const books = usePackage('books')
    const members = books.collection(schema.book_members)
    const admins = books.collection(schema.admins)
    const coreRows = usePackage('core').collection(coreSchema.org_pkg_access)

    const stage = (write: LevelWrite) => {
        const user = person.id
        if (write.table === 'admins' && write.op === 'insert') admins.insert({ id: newId(), user })
        else if (write.table === 'admins') admins.delete(write.id)
        else if (write.op === 'insert') {
            coreRows.insert({ id: newId(), user, pkg: 'books', access: write.access })
        } else {
            coreRows.update(write.id, draft => {
                draft.access = write.access
            })
        }
    }

    const setLevel = useMutation({
        mutationFn: (level: BooksLevel) => {
            const writes = levelPlan({
                level,
                targetOrgRole: person.orgRole,
                canWriteCore,
                coreRow: person.core,
                adminRow: person.admin,
            })
            return writes.length === 0 ? undefined : atomic(() => writes.forEach(stage))
        },
        onError,
    })

    const setRole = useMutation({
        mutationFn: function* (choice: RoleChoice) {
            const { member } = person
            if (choice === 'default') {
                if (member) yield members.delete(member.id)
            } else if (member) {
                yield members.update(member.id, draft => {
                    draft.role = choice
                })
            } else {
                yield members.insert({ id: newId(), book: bookId, user: person.id, role: choice })
            }
        },
        onError,
    })

    return {
        setLevel: setLevel.mutate,
        setRole: setRole.mutate,
        isPending: setLevel.isPending || setRole.isPending,
    }
}
