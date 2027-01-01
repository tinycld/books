import { HelpIcon } from '@tinycld/core/client/components/help/HelpIcon'
import { openPage } from '@tinycld/core/client/lib/open-page'
import { DIALOG_SUBMIT_SHORTCUT, Dialog } from '@tinycld/core/client/ui/dialog'
import {
    FormErrorSummary,
    MultiSelectInput,
    SelectInput,
    TextInput,
    useForm,
    useFormErrors,
    zodResolver,
} from '@tinycld/core/client/ui/form'
import { useRef } from 'react'
import { Text, View } from 'react-native'
import { type CreateAttempt, useCreateBook } from '../../hooks/use-book-mutations'
import type { Book } from '../../hooks/use-books'
import {
    BLANK_BOOK,
    type BookFormValues,
    bookFormSchema,
    COPY_KIND_OPTIONS,
    DEFAULT_LEVEL_OPTIONS,
} from '../../lib/book-forms'
import { bookHref } from '../../lib/book-href'
import { rootErrorOnly } from '../../lib/root-errors'
import { slugFromName } from '../../shared/book-slug'

interface NewBookDialogProps {
    isVisible: boolean
    books: Book[]
    onClose: () => void
}

function useNewBookDialog(books: Book[], onClose: () => void) {
    const attempt = useRef<CreateAttempt>({ slug: '', name: '', id: '' })
    const form = useForm<BookFormValues>({
        resolver: (values, context, options) => {
            // A Books admin reads each book, so these are all the slugs. The book of this dialog is not another one
            const others = books.filter(book => book.id !== attempt.current.id)
            const schema = bookFormSchema(new Set(others.map(book => book.slug)))
            return zodResolver(schema)(values, context, options)
        },
        defaultValues: BLANK_BOOK,
    })
    const create = useCreateBook(form, attempt)
    const open = (slug: string) => {
        onClose()
        openPage(bookHref(slug, 'dashboard'))
    }
    const submit = form.handleSubmit(values => create.mutate(values, { onSuccess: open }))
    return {
        form,
        copyFromOptions: [
            { value: '', label: 'Nothing' },
            ...books.map(book => ({ value: book.id, label: book.name })),
        ],
        isPending: create.isPending,
        // The slug follows the name until the person types a slug of their own
        followName: (name: string) => {
            if (form.getFieldState('slug').isDirty) return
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

function NewBookForm({ books, onClose }: Omit<NewBookDialogProps, 'isVisible'>) {
    const { form, copyFromOptions, isPending, followName, submit, close } = useNewBookDialog(
        books,
        onClose
    )
    const errors = useFormErrors({ control: form.control })
    return (
        <Dialog isOpen onClose={close} title="New book" testID="books-book-new-dialog">
            <Dialog.Body>
                <View className="gap-2">
                    <View className="flex-row justify-end">
                        <HelpIcon topic="books:books-and-companies" />
                    </View>
                    <FormErrorSummary
                        isEnabled
                        testID="books-book-new-errors"
                        errors={rootErrorOnly(errors)}
                        showFieldNames={false}
                    />
                    <TextInput
                        control={form.control}
                        name="name"
                        label="Name"
                        autoFocus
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
                        name="defaultLevel"
                        label="Default access"
                        options={DEFAULT_LEVEL_OPTIONS}
                        testID="books-book-new-level"
                    />
                    <SelectInput
                        control={form.control}
                        name="copyFrom"
                        label="Copy from"
                        options={copyFromOptions}
                        testID="books-book-new-copy-from"
                    />
                    <MultiSelectInput
                        control={form.control}
                        name="copyKinds"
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
                    shortcut={DIALOG_SUBMIT_SHORTCUT}
                    testID="books-book-new-submit"
                />
            </Dialog.Footer>
        </Dialog>
    )
}

// The form mounts with the dialog, so each opening starts empty
export function NewBookDialog({ isVisible, ...props }: NewBookDialogProps) {
    if (!isVisible) return null
    return <NewBookForm {...props} />
}
