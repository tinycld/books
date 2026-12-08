import { useAuth } from '@tinycld/core/lib/auth'
import { handleMutationErrorsWithForm } from '@tinycld/core/lib/errors'
import { useMutation } from '@tinycld/core/lib/mutations'
import { useOrgHref } from '@tinycld/core/lib/org-routes'
import { useStore } from '@tinycld/core/lib/pocketbase'
import { useUrl } from '@tinycld/core/lib/use-url'
import { router, useNavigation } from 'expo-router'
import { newRecordId } from 'pbtsdb/core'
import type { FieldValues, UseFormSetError } from 'react-hook-form'
import type { BookFormValues, RenameBookValues } from '../lib/book-forms'
import { nextBookSort } from '../lib/book-forms'
import { bookPath, bookSlugFromPathname, defaultBook } from '../lib/book-routes'
import { useBookStore } from '../stores/book-store'
import { useSwitchBook } from './useBookSwitcher'
import { useReadableBooks } from './useReadableBooks'

type FormErrors<T extends FieldValues> = { setError: UseFormSetError<T>; getValues: () => T }

// Each dialog draws the refusal in its own FormErrorSummary: a slug refusal lands on the
// slug field, and a refusal with no field ("Only an empty book can be deleted.") on root.
function formErrors<T extends FieldValues>(form: FormErrors<T>, operation: string) {
    return handleMutationErrorsWithForm({
        ...form,
        operation,
        collection: 'books_books',
        rootMessage: true,
    })
}

export function useCreateBook(form: FormErrors<BookFormValues>) {
    const [booksCollection] = useStore('books_books')
    const { books } = useReadableBooks()
    const orgHref = useOrgHref()
    return useMutation({
        mutationFn: function* (values: BookFormValues) {
            yield booksCollection.insert({
                id: newRecordId(),
                name: values.name,
                slug: values.slug,
                default_level: values.default_level,
                archived: false,
                sort: nextBookSort(books),
                copy_from: values.copy_from,
                copy_kinds: values.copy_kinds,
            })
        },
        // A new book opens on its setup (Q56).
        onSuccess: (_data, values) => router.replace(orgHref(bookPath(values.slug, 'setup'))),
        onError: formErrors(form, 'books.create-book'),
    })
}

export function useRenameBook(form: FormErrors<RenameBookValues>) {
    const [booksCollection] = useStore('books_books')
    return useMutation({
        mutationFn: function* ({ id, name }: { id: string; name: string }) {
            yield booksCollection.update(id, draft => {
                draft.name = name
            })
        },
        onError: formErrors(form, 'books.rename-book'),
    })
}

export function useArchiveBook(form: FormErrors<Record<string, never>>) {
    const [booksCollection] = useStore('books_books')
    return useMutation({
        mutationFn: function* ({ id, archived }: { id: string; archived: boolean }) {
            yield booksCollection.update(id, draft => {
                draft.archived = archived
            })
        },
        onError: formErrors(form, 'books.archive-book'),
    })
}

// Deleting the book the URL shows then moves to another book, so the person is never
// left on a book that is gone. Off Books (core Settings) the URL names no book, and the
// panel's book scope picks another book on its own. The dialog's move runs only while its
// screen is still focused: a person who left Books while the delete was sent stays where
// they went (N11). Either way the book is marked deleted, and when the dialog does not move
// it drops the leaving mark. The book's layout then resolves the book as missing and, when
// it is shown (now, after a Back inside the book, or when the person comes back to Books),
// goes to another book itself (deletedBookTarget).
//
// Not optimistic: most books hold records, so the server usually refuses, and a row that
// left at once would take the book's screens, this dialog and its refusal with it. While
// the delete of the URL's book is sent, the book layout keeps that book (markLeaving), so
// the server's removal of the row does not show the "cannot be opened" frame before the
// move; entering the next book, or the layout losing focus, clears the mark.
export function useDeleteBook(form: FormErrors<{ confirm: string }>) {
    const [booksCollection] = useStore('books_books')
    const { books } = useReadableBooks()
    const { user } = useAuth()
    const urlSlug = bookSlugFromPathname(useUrl().pathname)
    const navigation = useNavigation()
    const switchBook = useSwitchBook()
    const markLeaving = useBookStore(s => s.markLeaving)
    const markDeleted = useBookStore(s => s.markDeleted)
    const onRefused = formErrors(form, 'books.delete-book')
    return useMutation({
        mutationFn: function* ({ id, slug }: { id: string; slug: string }) {
            if (slug === urlSlug) markLeaving(slug)
            yield booksCollection.delete(id, { optimistic: false })
        },
        onSuccess: (_data, { id, slug }) => {
            markDeleted(user.id, slug)
            const next = defaultBook(books.filter(book => book.id !== id))
            if (slug === urlSlug && navigation.isFocused() && next) {
                switchBook(next.slug)
                return
            }
            if (useBookStore.getState().leavingSlug === slug) markLeaving(null)
        },
        onError: error => {
            markLeaving(null)
            onRefused(error)
        },
    })
}
