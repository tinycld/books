import { useWritesAvailable } from '@tinycld/core/client/lib/use-writes-available'
import { DIALOG_SUBMIT_SHORTCUT, Dialog } from '@tinycld/core/client/ui/dialog'
import type { z } from '@tinycld/core/client/ui/form'
import {
    FormErrorSummary,
    TextInput,
    useForm,
    useFormErrors,
    zodResolver,
} from '@tinycld/core/client/ui/form'
import { View } from 'react-native'
import { useRenameBook } from '../../hooks/use-book-mutations'
import type { Book } from '../../hooks/use-books'
import { renameBookSchema } from '../../lib/book-forms'
import { rootErrorOnly } from '../../lib/root-errors'

function useRenameBookDialog(book: Book, onClose: () => void) {
    const form = useForm<z.infer<typeof renameBookSchema>>({
        resolver: zodResolver(renameBookSchema),
        defaultValues: { name: book.name },
    })
    const rename = useRenameBook(form)
    // The button disables itself; this also stops the Enter key
    const writes = useWritesAvailable()
    const submit = form.handleSubmit(({ name }) => {
        if (writes.available) rename.mutate({ id: book.id, name }, { onSuccess: onClose })
    })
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
    const errors = useFormErrors({ control: form.control })
    return (
        <Dialog isOpen onClose={close} title="Rename book" testID="books-book-rename-dialog">
            <Dialog.Body>
                <View className="gap-2">
                    <FormErrorSummary
                        isEnabled
                        testID="books-book-rename-errors"
                        errors={rootErrorOnly(errors)}
                        showFieldNames={false}
                    />
                    <TextInput
                        control={form.control}
                        name="name"
                        label="Name"
                        autoFocus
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
                    shortcut={DIALOG_SUBMIT_SHORTCUT}
                    testID="books-book-rename-submit"
                />
            </Dialog.Footer>
        </Dialog>
    )
}

export function RenameBookDialog({ book, onClose }: { book: Book | null; onClose: () => void }) {
    if (!book) return null
    return <RenameBookForm key={book.id} book={book} onClose={onClose} />
}
