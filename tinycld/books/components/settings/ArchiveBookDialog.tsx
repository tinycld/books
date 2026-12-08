import { Dialog } from '@tinycld/core/ui/dialog'
import { FormErrorSummary, useForm } from '@tinycld/core/ui/form'
import { Text, View } from 'react-native'
import { useArchiveBook } from '../../hooks/useBookMutations'
import type { DialogBook } from '../../hooks/useBooksSection'
import { rootErrorOnly } from '../../lib/root-errors'

type Book = Pick<DialogBook, 'id' | 'name' | 'archived'>

interface ArchiveBookDialogProps {
    book: Book | null
    onClose: () => void
}

function archiveTexts(book: Book) {
    if (book.archived) {
        return {
            title: 'Unarchive book',
            text: `Unarchive ${book.name}? People with access can change it again.`,
            action: 'Unarchive',
        }
    }
    return {
        title: 'Archive book',
        text: `Archive ${book.name}? It stays readable, and nobody can change it until it is unarchived.`,
        action: 'Archive',
    }
}

function useArchiveBookDialog(book: Book, onClose: () => void) {
    // No field: the form only carries a refusal to the error summary.
    const form = useForm<Record<string, never>>({ defaultValues: {} })
    const archive = useArchiveBook({ setError: form.setError, getValues: form.getValues })
    const submit = form.handleSubmit(() =>
        archive.mutate({ id: book.id, archived: !book.archived }, { onSuccess: onClose })
    )
    return {
        form,
        texts: archiveTexts(book),
        isPending: archive.isPending,
        submit: () => void submit(),
        close: () => {
            if (!archive.isPending) onClose()
        },
    }
}

function ArchiveBookForm({ book, onClose }: { book: Book; onClose: () => void }) {
    const { form, texts, isPending, submit, close } = useArchiveBookDialog(book, onClose)
    const { errors, isSubmitted } = form.formState
    return (
        <Dialog isOpen onClose={close} title={texts.title} testID="books-book-archive-dialog">
            <Dialog.Body>
                <View className="gap-2">
                    <FormErrorSummary
                        testID="books-book-archive-errors"
                        errors={rootErrorOnly(errors)}
                        showFieldNames={false}
                        isEnabled={isSubmitted}
                    />
                    <Text className="text-sm text-foreground">{texts.text}</Text>
                </View>
            </Dialog.Body>
            <Dialog.Footer>
                <Dialog.CancelButton onPress={close} isDisabled={isPending} />
                <Dialog.ActionButton
                    label={texts.action}
                    onPress={submit}
                    isDisabled={isPending}
                    testID="books-book-archive-submit"
                />
            </Dialog.Footer>
        </Dialog>
    )
}

export function ArchiveBookDialog({ book, onClose }: ArchiveBookDialogProps) {
    if (!book) return null
    return <ArchiveBookForm key={book.id} book={book} onClose={onClose} />
}
