// The dialog that a menu of the list or a button of the page of an entry opened. Each screen holds its own target
import { useDeleteDraft } from '../../hooks/use-delete-draft'
import { useEntry } from '../../hooks/use-entry'
import { useEntryActions } from '../../hooks/use-entry-actions'
import type { EntryDialogTarget } from '../../stores/entries-ui-store'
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
    // The list can hold the row only as a search result: the delete needs it in the store
    const { isLoading } = useEntry(target.entryId)
    const remove = useDeleteDraft(() => {
        onClose()
        onDeleted?.()
    }, target.entryId)
    const isPending = remove.isPending || isLoading
    return <DeleteDraftDialog remove={{ ...remove, isPending, cancel: onClose }} />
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
            // A dialog that the person left is gone, and its late result then moves nobody
            onConfirm={values =>
                actions.reverse(values, reversal => {
                    onClose()
                    onReversed(reversal)
                })
            }
            onCancel={onClose}
        />
    )
}

interface EntryDialogsProps {
    target: EntryDialogTarget | null
    onClose: (target: EntryDialogTarget) => void
    onReversed: (reversal: string) => void
    onDeleted?: () => void
}

export function EntryDialogs({ target, onClose, onReversed, onDeleted }: EntryDialogsProps) {
    if (!target) return null
    const props = { target, onClose: () => onClose(target), onReversed }
    const key = `${target.kind}:${target.entryId}`
    if (target.kind === 'delete') return <DeleteDialog key={key} {...props} onDeleted={onDeleted} />
    return <PostedDialog key={key} {...props} />
}
