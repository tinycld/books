import { Dialog } from '@tinycld/core/ui/dialog'
import { FormErrorSummary, TextInput, useForm, zodResolver } from '@tinycld/core/ui/form'
import { View } from 'react-native'
import { useRenameBook } from '../../hooks/useBookMutations'
import type { DialogBook } from '../../hooks/useBooksSection'
import { type RenameBookValues, renameBookSchema } from '../../lib/book-forms'
import { rootErrorOnly } from '../../lib/root-errors'

type Book = Pick<DialogBook, 'id' | 'name'>

interface RenameBookDialogProps {
    book: Book | null
    onClose: () => void
}

function useRenameBookDialog(book: Book, onClose: () => void) {
    const form = useForm<RenameBookValues>({
        resolver: zodResolver(renameBookSchema),
        defaultValues: { name: book.name },
    })
    const rename = useRenameBook({ setError: form.setError, getValues: form.getValues })
    const submit = form.handleSubmit(({ name }) =>
        rename.mutate({ id: book.id, name }, { onSuccess: onClose })
    )
    return {
        form,
        isPending: rename.isPending,
        submit: () => void submit(),
        close: () => {
            if (!rename.isPending) onClose()
        },
    }
}

function RenameBookForm({ book, onClose }: { book: Book; onClose: () => void }) {
    const { form, isPending, submit, close } = useRenameBookDialog(book, onClose)
    const { errors, isSubmitted } = form.formState
    return (
        <Dialog isOpen onClose={close} title="Rename book" testID="books-book-rename-dialog">
            <Dialog.Body>
                <View className="gap-2">
                    <FormErrorSummary
                        testID="books-book-rename-errors"
                        errors={rootErrorOnly(errors)}
                        showFieldNames={false}
                        isEnabled={isSubmitted}
                    />
                    <TextInput
                        control={form.control}
                        name="name"
                        label="Name"
                        onSubmitEditing={submit}
                        testID="books-book-rename-name"
                    />
                </View>
            </Dialog.Body>
            <Dialog.Footer>
                <Dialog.CancelButton onPress={close} isDisabled={isPending} />
                <Dialog.ActionButton
                    label="Rename"
                    onPress={submit}
                    isDisabled={isPending}
                    testID="books-book-rename-submit"
                />
            </Dialog.Footer>
        </Dialog>
    )
}

export function RenameBookDialog({ book, onClose }: RenameBookDialogProps) {
    if (!book) return null
    return <RenameBookForm key={book.id} book={book} onClose={onClose} />
}
