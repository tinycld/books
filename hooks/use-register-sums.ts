// The sums that the balances of a register start from. The answer of a function is not live, so it is read again after
// each change of a line
import type { Connection } from '@ferrobase/client'
import { useFerrobase } from '@ferrobase/client/react'
import { useQuery } from '@tanstack/react-query'
import { log } from '@tinycld/core/client/lib/logger'
import { useEffect } from 'react'
import type { Rpc } from '../ferrobase-rpc'
import type { RegisterRange } from '../shared/register'

export function useRegisterSums(accountId: string, range: RegisterRange) {
    // The app has one type of connection, which knows no function
    const connection = useFerrobase().connection as Connection<Rpc>
    const { data, error, refetch, isFetching } = useQuery({
        queryKey: ['books', 'register-sums', accountId, range.from, range.to],
        queryFn: () => connection.call('books.registerStart', { account: accountId, ...range }),
        // A later visit must not show the sums of before beside the lines of now
        gcTime: 0,
        retry: false,
    })

    // Also after a reconnect, when a change can be lost
    useEffect(
        () =>
            connection.watch(['books/journal_lines'], {
                onChange: () => void refetch(),
                onRefused: refused => log.warn('books.register.watch', 'not watched', { refused }),
                onError: failure => log.error('books.register.watch', failure),
            }),
        [connection, refetch]
    )

    return {
        sums: data,
        isError: error !== null,
        isReadingAgain: isFetching && data !== undefined,
        retry: () => void refetch(),
    }
}
