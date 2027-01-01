// The changes of the chart that need no form: active or inactive, and delete
import { usePackage } from '@ferrobase/client/react'
import { errorToString } from '@tinycld/core/client/lib/errors'
import { useMutation } from '@tinycld/core/client/lib/mutations'
import { useRef, useState } from 'react'
import schema from '../schema'

interface Change {
    /** In the order of the writes: a sub-account goes inactive before its parent */
    ids: string[]
    inactive: boolean
}

export function useAccountActions() {
    const accounts = usePackage('books').collection(schema.accounts)
    const [error, setError] = useState<string | null>(null)
    const done = useRef(0)
    // Two presses in one tick see the same state, so a ref
    const inFlight = useRef(false)
    const change = useMutation({
        mutationFn: function* ({ ids, inactive }: Change) {
            for (const id of ids) {
                yield accounts.update(id, draft => {
                    draft.inactive = inactive
                })
                done.current += 1
            }
        },
        onError: (failure, { ids }) => {
            const message = errorToString(failure)
            setError(
                ids.length > 1
                    ? `${done.current} of ${ids.length} made inactive. ${message}`
                    : message
            )
        },
        onSettled: () => {
            inFlight.current = false
        },
    })

    const setInactive = (ids: string[], inactive: boolean, onDone?: () => void) => {
        if (inFlight.current || ids.length === 0) return
        inFlight.current = true
        done.current = 0
        setError(null)
        change.mutate({ ids, inactive }, { onSuccess: onDone })
    }

    return {
        setInactive,
        isWorking: change.isPending,
        error,
        dismissError: () => setError(null),
    }
}

export type AccountActions = ReturnType<typeof useAccountActions>
