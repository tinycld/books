import { HelpIcon } from '@tinycld/core/components/help/HelpIcon'
import { Dialog } from '@tinycld/core/ui/dialog'
import {
    FormErrorSummary,
    MultiSelectInput,
    SelectInput,
    TextInput,
    useForm,
    zodResolver,
} from '@tinycld/core/ui/form'
import { Text, View } from 'react-native'
import { useCreateBook } from '../../hooks/useBookMutations'
import { useReadableBooks } from '../../hooks/useReadableBooks'
import {
    BLANK_BOOK,
    type BookFormValues,
    bookFormSchema,
    COPY_KIND_OPTIONS,
    DEFAULT_LEVEL_OPTIONS,
} from '../../lib/book-forms'
import { slugFromName } from '../../lib/book-slug'
import { rootErrorOnly } from '../../lib/root-errors'

interface NewBookDialogProps {
    isVisible: boolean
    onClose: () => void
}

function useNewBookDialog(onClose: () => void) {
    // A books admin reads every book, so these are all the slugs there are.
    const { books } = useReadableBooks()
    const takenSlugs = new Set(books.map(book => book.slug))
    const form = useForm<BookFormValues>({
        resolver: zodResolver(bookFormSchema(takenSlugs)),
        defaultValues: BLANK_BOOK,
    })
    const create = useCreateBook({ setError: form.setError, getValues: form.getValues })
    const submit = form.handleSubmit(values => create.mutate(values, { onSuccess: onClose }))
    const copyFromOptions = [
        { value: '', label: 'Nothing' },
        ...books.map(book => ({ value: book.id, label: book.name })),
    ]
    return {
        form,
        copyFromOptions,
        isPending: create.isPending,
        // The slug follows the name until the person types a slug of their own.
        followName: (name: string) => {
            if (form.getFieldState('slug').isDirty) return
            // After a failed submit, the shown slug error follows the new slug at once.
            form.setValue('slug', slugFromName(name), {
                shouldValidate: form.formState.isSubmitted,
            })
        },
        submit: () => void submit(),
        close: () => {
            if (!create.isPending) onClose()
        },
    }
}

function NewBookForm({ onClose }: { onClose: () => void }) {
    const { form, copyFromOptions, isPending, followName, submit, close } =
        useNewBookDialog(onClose)
    const { errors, isSubmitted } = form.formState
    return (
        <Dialog isOpen onClose={close} title="New book" testID="books-book-new-dialog">
            <Dialog.Body>
                <View className="gap-2">
                    <View className="flex-row justify-end">
                        <HelpIcon topic="books:books-and-companies" />
                    </View>
                    <FormErrorSummary
                        testID="books-book-new-errors"
                        errors={rootErrorOnly(errors)}
                        showFieldNames={false}
                        isEnabled={isSubmitted}
                    />
                    <TextInput
                        control={form.control}
                        name="name"
                        label="Name"
                        onValueChange={followName}
                        testID="books-book-new-name"
                    />
                    <TextInput
                        control={form.control}
                        name="slug"
                        label="Slug"
                        autoCapitalize="none"
                        autoCorrect={false}
                        testID="books-book-new-slug"
                    />
                    <SelectInput
                        control={form.control}
                        name="default_level"
                        label="Default access"
                        options={DEFAULT_LEVEL_OPTIONS}
                        testID="books-book-new-level"
                    />
                    <SelectInput
                        control={form.control}
                        name="copy_from"
                        label="Copy from"
                        options={copyFromOptions}
                        testID="books-book-new-copy-from"
                    />
                    <MultiSelectInput
                        control={form.control}
                        name="copy_kinds"
                        label="Copy"
                        options={COPY_KIND_OPTIONS}
                    />
                    <Text className="text-xs text-muted-foreground">
                        Customers and vendors are never copied.
                    </Text>
                </View>
            </Dialog.Body>
            <Dialog.Footer>
                <Dialog.CancelButton
                    onPress={close}
                    isDisabled={isPending}
                    testID="books-book-new-cancel"
                />
                <Dialog.ActionButton
                    label="Create"
                    onPress={submit}
                    isDisabled={isPending}
                    testID="books-book-new-submit"
                />
            </Dialog.Footer>
        </Dialog>
    )
}

// The form mounts with the dialog, so each opening starts blank.
export function NewBookDialog({ isVisible, onClose }: NewBookDialogProps) {
    if (!isVisible) return null
    return <NewBookForm onClose={onClose} />
}
