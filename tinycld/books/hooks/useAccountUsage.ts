import { and, count, eq } from '@tanstack/db'
import { useLiveQuery } from '@tanstack/react-db'
import { useStore } from '@tinycld/core/lib/pocketbase'
import { bookKey, inBook } from '../lib/book-query'
import type { LiveRecovery } from '../lib/live-recovery'
import { useBookId } from './useBook'

// What stops an account's type from changing or the account from being deleted:
// journal lines posted to it and sub-accounts under it (active or not, as the
// server counts them).
export function useAccountUsage(accountId: string | null) {
    const bookId = useBookId()
    const [linesCollection, accountsCollection] = useStore('books_journal_lines', 'books_accounts')
    const lineUsage = useLiveQuery({
        queryKey: bookKey(bookId, 'books-account-line-usage', accountId),
        query: query => {
            if (accountId === null) return undefined
            return query
                .from({ line: linesCollection })
                .where(({ line }) => and(eq(line.account, accountId), inBook(line.book, bookId)))
                .groupBy(({ line }) => line.account)
                .select(({ line }) => ({ lines: count(line.id) }))
        },
    })
    const childUsage = useLiveQuery({
        queryKey: bookKey(bookId, 'books-account-child-usage', accountId),
        query: query => {
            if (accountId === null) return undefined
            return query
                .from({ child: accountsCollection })
                .where(({ child }) => and(eq(child.parent, accountId), inBook(child.book, bookId)))
                .groupBy(({ child }) => child.parent)
                .select(({ child }) => ({ children: count(child.id) }))
        },
    })
    // Each part is non-empty only when its own query failed, so a retry restarts only
    // the failed reads.
    const recoveries: LiveRecovery[] = [
        lineUsage.isError ? { queries: [lineUsage.collection], sources: [linesCollection] } : null,
        childUsage.isError
            ? { queries: [childUsage.collection], sources: [accountsCollection] }
            : null,
    ].filter(part => part !== null)
    return {
        lines: lineUsage.data?.[0]?.lines ?? 0,
        children: childUsage.data?.[0]?.children ?? 0,
        isReady: accountId === null || (lineUsage.isReady && childUsage.isReady),
        loadFailed: lineUsage.isError || childUsage.isError,
        recoveries,
    }
}
