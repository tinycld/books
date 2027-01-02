import { DIALOG_SUBMIT_SHORTCUT, Dialog } from '@tinycld/core/client/ui/dialog'
import { Text } from 'react-native'

interface VoidDialogProps {
    number: string
    isPending: boolean
    error: string | null
    onConfirm: () => void
    onCancel: () => void
}

function ignore() {}

export function VoidDialog({ number, isPending, error, onConfirm, onCancel }: VoidDialogProps) {
    return (
        <Dialog
            isOpen
            onClose={isPending ? ignore : onCancel}
            title={`Void ${number}?`}
            testID="void-dialog"
            hasCloseButton={false}
        >
            <Dialog.Body>
                <Text className="text-sm text-foreground">
                    A reversing entry is posted in the original period. The number is kept.
                </Text>
                <Refusal message={error} />
            </Dialog.Body>
            <Dialog.Footer>
                <Dialog.CancelButton onPress={onCancel} isDisabled={isPending} />
                <Dialog.ActionButton
                    label="Void entry"
                    onPress={isPending ? ignore : onConfirm}
                    isDisabled={isPending}
                    isDestructive
                    shortcut={DIALOG_SUBMIT_SHORTCUT}
                    testID="void-confirm"
                />
            </Dialog.Footer>
        </Dialog>
    )
}

function Refusal({ message }: { message: string | null }) {
    if (!message) return null
    return (
        <Text testID="void-error" role="alert" className="text-sm text-danger">
            {message}
        </Text>
    )
}
