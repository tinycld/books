import { Dialog } from '@tinycld/core/ui/dialog'
import {
    confirmTextSchema,
    FormErrorSummary,
    TextInput,
    useForm,
    zodResolver,
} from '@tinycld/core/ui/form'
import { Text, View } from 'react-native'
import { useDeleteBook } from '../../hooks/useBookMutations'
import type { DialogBook } from '../../hooks/useBooksSection'
import { rootErrorOnly } from '../../lib/root-errors'

type Book = Pick<DialogBook, 'id' | 'slug' | 'name'>

interface DeleteBookDialogProps {
    book: Book | null
    onClose: () => void
}

function useDeleteBookDialog(book: Book, onClose: () => void) {
    const form = useForm<{ confirm: string }>({
        resolver: zodResolver(confirmTextSchema(book.name)),
        defaultValues: { confirm: '' },
    })
    const remove = useDeleteBook({ setError: form.setError, getValues: form.getValues })
    const submit = form.handleSubmit(() =>
        remove.mutate({ id: book.id, slug: book.slug }, { onSuccess: onClose })
    )
    return {
        form,
        isPending: remove.isPending,
        submit: () => void submit(),
        close: () => {
            if (!remove.isPending) onClose()
        },
    }
}

function DeleteBookForm({ book, onClose }: { book: Book; onClose: () => void }) {
    const { form, isPending, submit, close } = useDeleteBookDialog(book, onClose)
    const { errors, isSubmitted } = form.formState
    return (
        <Dialog isOpen onClose={close} title="Delete book" testID="books-book-delete-dialog">
            <Dialog.Body>
                <View className="gap-2">
                    <FormErrorSummary
                        testID="books-book-delete-errors"
                        errors={rootErrorOnly(errors)}
                        showFieldNames={false}
                        isEnabled={isSubmitted}
                    />
                    <Text className="text-sm text-foreground">
                        Delete {book.name}? Only a book with no records can be deleted.
                    </Text>
                    <TextInput
                        control={form.control}
                        name="confirm"
                        label={`Type ${book.name.trim()} to confirm`}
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
                    testID="books-book-delete-submit"
                />
            </Dialog.Footer>
        </Dialog>
    )
}

export function DeleteBookDialog({ book, onClose }: DeleteBookDialogProps) {
    if (!book) return null
    return <DeleteBookForm key={book.id} book={book} onClose={onClose} />
}
