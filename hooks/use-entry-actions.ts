// The void and the reversal of a posted entry. Both need the server now: offline they say so at once
import { type Connection, newId } from '@ferrobase/client'
import { useFerrobase } from '@ferrobase/client/react'
import { useMutation } from '@tinycld/core/client/lib/mutations'
import { useWritesAvailable } from '@tinycld/core/client/lib/use-writes-available'
import { useState } from 'react'
import type { Rpc } from '../ferrobase-rpc'
import { failureOf, OFFLINE_TEXT } from '../lib/entry-failure'

interface ReverseValues {
    date: string
    memo: string
}

export function useEntryActions(entryId: string) {
    const connection = useFerrobase().connection as Connection<Rpc>
    const writes = useWritesAvailable()
    const [error, setError] = useState<string | null>(null)
    // One id for each opening of the dialog: a second send after a lost answer makes no second reversal
    const [reversalId] = useState(newId)
    const fail = (failure: unknown) =>
        setError(failureOf(failure, 'The entry did not change').message)
    const voiding = useMutation({
        mutationFn: () => connection.call('books.voidEntry', { id: entryId }),
        onError: fail,
    })
    const reversing = useMutation({
        mutationFn: ({ date, memo }: ReverseValues) =>
            connection.call('books.reverseEntry', { id: entryId, newId: reversalId, date, memo }),
        onError: fail,
    })
    const start = () => {
        setError(null)
        if (!writes.available) setError(OFFLINE_TEXT)
        return writes.available
    }
    return {
        error,
        isVoiding: voiding.isPending,
        isReversing: reversing.isPending,
        voidEntry: (onDone: () => void) => {
            if (start() && !voiding.isPending) voiding.mutate(undefined, { onSuccess: onDone })
        },
        reverse: (values: ReverseValues, onDone: (reversal: string) => void) => {
            if (!start() || reversing.isPending) return
            reversing.mutate(values, { onSuccess: () => onDone(reversalId) })
        },
    }
}
