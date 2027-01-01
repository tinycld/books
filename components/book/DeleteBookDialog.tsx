import { DIALOG_SUBMIT_SHORTCUT, Dialog } from '@tinycld/core/client/ui/dialog'
import {
    confirmTextSchema,
    FormErrorSummary,
    TextInput,
    useForm,
    useFormErrors,
    zodResolver,
} from '@tinycld/core/client/ui/form'
import { Text, View } from 'react-native'
import { useDeleteBook } from '../../hooks/use-book-mutations'
import type { Book } from '../../hooks/use-books'
import { rootErrorOnly } from '../../lib/root-errors'
import { useBookStore } from '../../stores/book-store'

function useDeleteBookDialog(book: Book, onClose: () => void) {
    const form = useForm<{ confirm: string }>({
        resolver: zodResolver(confirmTextSchema(book.name)),
        defaultValues: { confirm: '' },
    })
    const remove = useDeleteBook(form)
    const submit = form.handleSubmit(() =>
        remove.mutate({ id: book.id, slug: book.slug }, { onSuccess: onClose })
    )
    return {
        form,
        isPending: remove.isPending,
        submit: () => void submit(),
        close: () => {
            if (remove.isPending) return
            // After a lost answer the screen of the book was held
            useBookStore.getState().leave(null)
            onClose()
        },
    }
}

function DeleteBookForm({ book, onClose }: { book: Book; onClose: () => void }) {
    const { form, isPending, submit, close } = useDeleteBookDialog(book, onClose)
    const errors = useFormErrors({ control: form.control })
    return (
        <Dialog isOpen onClose={close} title="Delete book" testID="books-book-delete-dialog">
            <Dialog.Body>
                <View className="gap-2">
                    <FormErrorSummary
                        isEnabled
                        testID="books-book-delete-errors"
                        errors={rootErrorOnly(errors)}
                        showFieldNames={false}
                    />
                    <Text className="text-sm text-foreground">
                        Delete {book.name}? Only a book with no records can be deleted.
                    </Text>
                    <TextInput
                        control={form.control}
                        name="confirm"
                        label={`Type ${book.name.trim()} to confirm`}
                        autoFocus
                        autoCapitalize="none"
                        autoCorrect={false}
                        testID="books-book-delete-confirm"
                    />
                </View>
            </Dialog.Body>
            <Dialog.Footer>
                <Dialog.CancelButton onPress={close} isDisabled={isPending} />
                <Dialog.ActionButton
                    label="Delete"
                    onPress={submit}
                    isDisabled={isPending}
                    isDestructive
                    shortcut={DIALOG_SUBMIT_SHORTCUT}
                    testID="books-book-delete-submit"
                />
            </Dialog.Footer>
        </Dialog>
    )
}

export function DeleteBookDialog({ book, onClose }: { book: Book | null; onClose: () => void }) {
    if (!book) return null
    return <DeleteBookForm key={book.id} book={book} onClose={onClose} />
}
