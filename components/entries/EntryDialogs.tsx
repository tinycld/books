// The dialog that a menu of the list or a button of the page of an entry opened
import { useDeleteDraft } from '../../hooks/use-delete-draft'
import { useEntry } from '../../hooks/use-entry'
import { useEntryActions } from '../../hooks/use-entry-actions'
import { type EntryDialogTarget, useEntriesUiStore } from '../../stores/entries-ui-store'
import { DeleteDraftDialog } from './DeleteDraftDialog'
import { ReverseDialog } from './ReverseDialog'
import { VoidDialog } from './VoidDialog'

interface DialogProps {
    target: EntryDialogTarget
    onClose: () => void
    /** After a reversal, unless the person left the screen meanwhile */
    onReversed: (reversal: string) => void
}

function DeleteDialog({ target, onClose, onDeleted }: DialogProps & { onDeleted?: () => void }) {
    const remove = useDeleteDraft(() => {
        onClose()
        onDeleted?.()
    }, target.entryId)
    return <DeleteDraftDialog remove={{ ...remove, cancel: onClose }} />
}

function PostedDialog({ target, onClose, onReversed }: DialogProps) {
    const { entry } = useEntry(target.entryId)
    const actions = useEntryActions(target.entryId)
    if (!entry) return null
    const number = entry.number ?? ''
    if (target.kind === 'void') {
        return (
            <VoidDialog
                number={number}
                isPending={actions.isVoiding}
                error={actions.error}
                onConfirm={() => actions.voidEntry(onClose)}
                onCancel={onClose}
            />
        )
    }
    return (
        <ReverseDialog
            number={number}
            entryDate={entry.date}
            isPending={actions.isReversing}
            error={actions.error}
            onConfirm={values =>
                actions.reverse(values, reversal => {
                    // A dialog that is gone was left: its result moves nobody
                    const isOpen = useEntriesUiStore.getState().dialog === target
                    onClose()
                    if (isOpen) onReversed(reversal)
                })
            }
            onCancel={onClose}
        />
    )
}

export function EntryDialogs({
    onReversed,
    onDeleted,
}: {
    onReversed: (reversal: string) => void
    onDeleted?: () => void
}) {
    const target = useEntriesUiStore(s => s.dialog)
    const closeDialog = useEntriesUiStore(s => s.closeDialog)
    if (!target) return null
    const props = { target, onClose: () => closeDialog(target), onReversed }
    const key = `${target.kind}:${target.entryId}`
    if (target.kind === 'delete') return <DeleteDialog key={key} {...props} onDeleted={onDeleted} />
    return <PostedDialog key={key} {...props} />
}
