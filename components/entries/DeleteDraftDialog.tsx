import { DIALOG_SUBMIT_SHORTCUT, Dialog } from '@tinycld/core/client/ui/dialog'
import { Text } from 'react-native'
import type { DeleteDraft } from '../../hooks/use-delete-draft'

type Shown = Pick<DeleteDraft, 'isOpen' | 'isPending' | 'error' | 'cancel' | 'confirm'>

function Refusal({ message }: { message: string | null }) {
    if (!message) return null
    return (
        <Text testID="delete-draft-error" role="alert" className="text-sm text-danger">
            {message}
        </Text>
    )
}

function ignore() {}

export function DeleteDraftDialog({ remove }: { remove: Shown }) {
    return (
        <Dialog
            isOpen={remove.isOpen}
            // A delete on its way keeps its question
            onClose={remove.isPending ? ignore : remove.cancel}
            title="Delete this draft?"
            testID="delete-draft-dialog"
            hasCloseButton={false}
        >
            <Dialog.Body>
                <Text className="text-sm text-foreground">
                    The draft and its lines are removed. This cannot be undone.
                </Text>
                <Refusal message={remove.error} />
            </Dialog.Body>
            <Dialog.Footer>
                <Dialog.CancelButton onPress={remove.cancel} isDisabled={remove.isPending} />
                <Dialog.ActionButton
                    label="Delete draft"
                    onPress={remove.confirm}
                    isDestructive
                    isDisabled={remove.isPending}
                    shortcut={DIALOG_SUBMIT_SHORTCUT}
                    testID="delete-draft-confirm"
                />
            </Dialog.Footer>
        </Dialog>
    )
}
