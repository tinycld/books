// The accounts of the book on screen, each with the sums of its posted lines
import { usePackage } from '@ferrobase/client/react'
import { eq } from '@tanstack/db'
import { materialize, useLiveQuery } from '@tanstack/react-db'
import { log } from '@tinycld/core/client/lib/logger'
import { reloadCrashed } from '../lib/reload-crashed'
import schema from '../schema'
import { useBook } from './use-book'

export function useAccounts() {
    const book = useBook()
    const books = usePackage('books')
    const accounts = books.collection(schema.accounts)
    const totals = books.collection(schema.account_totals)
    const { data, isReady, isLoadingError, isCrashed, collection } = useLiveQuery({
        queryKey: ['books-accounts', book.id],
        query: q =>
            q
                .from({ account: accounts })
                .where(({ account }) => eq(account.book, book.id))
                .select(({ account }) => ({
                    ...account,
                    total: materialize(
                        q
                            .from({ total: totals })
                            .where(({ total }) => eq(total.account, account.id))
                            .findOne()
                    ),
                })),
    })
    const rows = (data ?? []).map(({ total, ...account }) => ({
        ...account,
        number: account.number ?? '',
        parent: account.parent ?? '',
        inactive: account.inactive === true,
        currency: account.currency ?? '',
        debit_total: total?.debit_total ?? 0,
        credit_total: total?.credit_total ?? 0,
    }))
    return {
        accounts: rows,
        isReady,
        isError: isLoadingError || isCrashed,
        retry: () => {
            reloadCrashed(accounts, collection).catch(error => log.error('books.accounts', error))
        },
    }
}

export type Account = ReturnType<typeof useAccounts>['accounts'][number]
