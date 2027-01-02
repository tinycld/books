import { Dialog } from '@tinycld/core/client/ui/dialog'
import { TextInput, useForm, zodResolver } from '@tinycld/core/client/ui/form'
import { Text } from 'react-native'
import { defaultReverseDate, reverseSchema } from '../../shared/entry-schema'
import { localDay } from '../../shared/register'

interface ReverseDialogProps {
    number: string
    entryDate: string
    isPending: boolean
    error: string | null
    onConfirm: (values: { date: string; memo: string }) => void
    onCancel: () => void
}

function ignore() {}

export function ReverseDialog(props: ReverseDialogProps) {
    const { number, entryDate, isPending, error, onConfirm, onCancel } = props
    const { control, handleSubmit } = useForm({
        resolver: zodResolver(reverseSchema(entryDate)),
        defaultValues: {
            date: defaultReverseDate(entryDate, localDay(new Date())),
            memo: `Reversal of ${number}`,
        },
    })
    const submit = handleSubmit(onConfirm)
    return (
        <Dialog
            isOpen
            onClose={isPending ? ignore : onCancel}
            title={`Reverse ${number}`}
            testID="reverse-dialog"
        >
            <Dialog.Body>
                <TextInput
                    name="date"
                    control={control}
                    label="Reversal date"
                    hint="Not before the entry date"
                    testID="reverse-date"
                />
                <TextInput name="memo" control={control} label="Memo" testID="reverse-memo" />
                <Refusal message={error} />
            </Dialog.Body>
            <Dialog.Footer>
                <Dialog.CancelButton onPress={onCancel} isDisabled={isPending} />
                <Dialog.ActionButton
                    label="Reverse entry"
                    onPress={isPending ? ignore : submit}
                    isDisabled={isPending}
                    testID="reverse-confirm"
                />
            </Dialog.Footer>
        </Dialog>
    )
}

function Refusal({ message }: { message: string | null }) {
    if (!message) return null
    return (
        <Text testID="reverse-error" role="alert" className="text-sm text-danger">
            {message}
        </Text>
    )
}
