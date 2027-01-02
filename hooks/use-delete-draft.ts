// The delete of a draft, with its question. Its error stays in the dialog, also when the row comes back
import { usePackage } from '@ferrobase/client/react'
import { errorToString } from '@tinycld/core/client/lib/errors'
import { useMutation } from '@tinycld/core/client/lib/mutations'
import { useState } from 'react'
import schema from '../schema'

/** `initialId` opens the question at once, for a dialog that mounts when a person asks */
export function useDeleteDraft(onDeleted: (id: string) => void, initialId: string | null = null) {
    const entries = usePackage('books').collection(schema.journal_entries)
    const [id, setId] = useState(initialId)
    const [error, setError] = useState<string | null>(null)
    const remove = useMutation({
        mutationFn: function* (entryId: string) {
            yield entries.delete(entryId)
        },
        onSuccess: (_done, entryId) => {
            setId(null)
            onDeleted(entryId)
        },
        onError: failure => setError(errorToString(failure)),
    })
    return {
        isOpen: id !== null,
        isPending: remove.isPending,
        isDeleted: remove.isSuccess,
        error,
        open: (entryId: string) => {
            setError(null)
            setId(entryId)
        },
        cancel: () => setId(null),
        confirm: () => {
            if (id && !remove.isPending) remove.mutate(id)
        },
    }
}

export type DeleteDraft = ReturnType<typeof useDeleteDraft>
