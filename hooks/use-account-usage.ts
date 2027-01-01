// How many journal lines use one account. The server counts, so no line comes to the client
import { ferrobaseAggregate } from '@ferrobase/client'
import { useFerrobase } from '@ferrobase/client/react'
import { eq } from '@ferrobase/client/schema'
import { createCollection, useLiveQuery } from '@tanstack/react-db'
import { useEffect, useState, useSyncExternalStore } from 'react'
import schema from '../schema'

/** The component has a `key` of the account: the count is of the id of its first render. */
export function useAccountLines(accountId: string) {
    const { connection } = useFerrobase()
    const makeCounts = () =>
        createCollection(
            ferrobaseAggregate({
                connection,
                package: 'books',
                collection: schema.journal_lines,
                where: line => eq(line.account, accountId),
                measures: [{ fn: 'count', as: 'lines' }],
            })
        )
    const [counts, setCounts] = useState(makeCounts)
    useEffect(
        () => () => {
            void counts.cleanup()
        },
        [counts]
    )
    const hasErrors = () => counts.health.hasErrors
    const isError = useSyncExternalStore(
        onChange => counts.on('health:change', onChange),
        hasErrors,
        hasErrors
    )
    const { data, isReady } = useLiveQuery({
        queryKey: ['books-account-lines', accountId, counts.id],
        query: q => q.from({ count: counts }),
    })
    return {
        isReady: isReady && !isError,
        isError,
        lines: data?.[0]?.lines ?? 0,
        // An aggregate that ended does not start again
        retry: () => setCounts(makeCounts),
    }
}
