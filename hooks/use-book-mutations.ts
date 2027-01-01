import { type Connection, FerrobaseError, newId } from '@ferrobase/client'
import { useFerrobase, usePackage } from '@ferrobase/client/react'
import type { FormErrorHandler } from '@tinycld/core/client/lib/errors'
import { handleMutationErrorsWithForm } from '@tinycld/core/client/lib/errors'
import { useMutation } from '@tinycld/core/client/lib/mutations'
import type { RefObject } from 'react'
import type { FieldValues } from 'react-hook-form'
import type { Rpc } from '../ferrobase-rpc'
import { type BookFormValues, SLUG_TAKEN } from '../lib/book-forms'
import schema from '../schema'
import { useBookStore } from '../stores/book-store'

type Form<T extends FieldValues> = Pick<FormErrorHandler<T>, 'setError' | 'getValues'>

const onForm = <T extends FieldValues>(form: Form<T>, operation: string) =>
    handleMutationErrorsWithForm<T>({ ...form, operation, rootMessage: true })

const useRpc = () => useFerrobase().connection as Connection<Rpc>

// The schema knows the slugs of this page. The server refuses one that another person took since, with a text for a
// developer
const asFormError = (error: unknown) =>
    error instanceof FerrobaseError && error.code === 'conflict' && error.field === 'slug'
        ? { errors: { slug: SLUG_TAKEN } }
        : error

/** The book that a dialog tries to make. After a lost answer, its row can be here already. */
export interface CreateAttempt {
    slug: string
    name: string
    id: string
}

export function useCreateBook(form: Form<BookFormValues>, attempt: RefObject<CreateAttempt>) {
    const connection = useRpc()
    const show = onForm(form, 'books.create')
    // The same book keeps its id: after a lost answer, a second press of Create gives the book that the first one made
    const idFor = ({ slug, name }: BookFormValues) => {
        if (attempt.current.slug !== slug || attempt.current.name !== name) {
            attempt.current = { slug, name, id: newId() }
        }
        return attempt.current.id
    }
    return useMutation({
        mutationFn: async (values: BookFormValues) => {
            const { copyFrom, ...book } = values
            await connection.call('books.createBook', {
                ...book,
                id: idFor(values),
                ...(copyFrom && { copyFrom }),
            })
            useBookStore.getState().arrive(values.slug)
            return values.slug
        },
        onError: error => show(asFormError(error)),
    })
}

export function useDeleteBook(form: Form<{ confirm: string }>) {
    const connection = useRpc()
    const show = onForm(form, 'books.delete')
    return useMutation({
        mutationFn: async ({ id, slug }: { id: string; slug: string }) => {
            useBookStore.getState().leave(slug)
            await connection.call('books.deleteBook', { id })
        },
        // Also when the dialog is gone
        onSuccess: (_, { slug }) => useBookStore.getState().remove(slug),
        onError: error => {
            // With a lost answer the book can be gone: the screen of it stays until the dialog ends
            const isLost = error instanceof FerrobaseError && error.code === 'unknown_outcome'
            if (!isLost) useBookStore.getState().leave(null)
            show(error)
        },
    })
}

export function useRenameBook(form: Form<{ name: string }>) {
    const books = usePackage('books').collection(schema.books)
    return useMutation({
        mutationFn: function* ({ id, name }: { id: string; name: string }) {
            yield books.update(id, draft => {
                draft.name = name
            })
        },
        onError: onForm(form, 'books.rename'),
    })
}

export function useArchiveBook(form: Form<Record<string, never>>) {
    const books = usePackage('books').collection(schema.books)
    return useMutation({
        mutationFn: function* ({ id, archived }: { id: string; archived: boolean }) {
            yield books.update(id, draft => {
                draft.archived = archived
            })
        },
        onError: onForm(form, 'books.archive'),
    })
}
