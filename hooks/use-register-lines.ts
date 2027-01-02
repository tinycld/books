// The posted lines of one account in a range of days, in pages, each with its entry. The server filters and orders them
import { usePackage } from '@ferrobase/client/react'
import { and, eq, gte, lte } from '@tanstack/db'
import { materialize, toArray, useLiveInfiniteQuery } from '@tanstack/react-db'
import { log } from '@tinycld/core/client/lib/logger'
import { useState } from 'react'
import { reloadCrashed } from '../lib/reload-crashed'
import schema from '../schema'
import type { RegisterOrder, RegisterRange } from '../shared/register'

export const REGISTER_PAGE_SIZE = 200

export function useRegisterLines(accountId: string, range: RegisterRange, order: RegisterOrder) {
    const books = usePackage('books')
    const lines = books.collection(schema.journal_lines)
    const entries = books.collection(schema.journal_entries)
    const direction = order === 'newest' ? 'desc' : 'asc'
    const pages = useLiveInfiniteQuery(
        q =>
            q
                .from({ line: lines })
                .where(({ line }) =>
                    and(
                        eq(line.account, accountId),
                        eq(line.posted, true),
                        gte(line.date, range.from),
                        lte(line.date, range.to)
                    )
                )
                // A posted line has a day. With nulls first, a page could read the whole collection
                .orderBy(({ line }) => line.date, { direction, nulls: 'last' })
                .orderBy(({ line }) => line.id, direction)
                .select(({ line }) => ({
                    ...line,
                    header: materialize(
                        q
                            .from({ entry: entries })
                            .where(({ entry }) => eq(entry.id, line.entry))
                            .select(({ entry }) => ({
                                ...entry,
                                reversed: materialize(
                                    q
                                        .from({ original: entries })
                                        .where(({ original }) => eq(original.id, entry.reverses))
                                        .findOne()
                                ),
                            }))
                            .findOne()
                    ),
                    siblings: toArray(
                        q.from({ other: lines }).where(({ other }) => eq(other.entry, line.entry))
                    ),
                })),
        {
            queryKey: ['books-register', accountId, range.from, range.to, direction],
            pageSize: REGISTER_PAGE_SIZE,
        }
    )

    // A page that fails gives no error: the list only stays as long as it was
    const [asked, setAsked] = useState({ list: pages.collection, pages: 1 })
    const isNextFailed =
        asked.list === pages.collection &&
        asked.pages > pages.pages.length &&
        !pages.isFetchingNextPage

    return {
        rows: pages.data,
        isReady: !pages.isLoading,
        isError: pages.isLoadingError || pages.isCrashed,
        hasMore: pages.hasNextPage,
        isLoadingMore: pages.isFetchingNextPage,
        isNextFailed,
        loadMore: () => {
            setAsked({ list: pages.collection, pages: pages.pages.length + 1 })
            void pages.fetchNextPage()
        },
        retry: () => {
            // A list that is loaded again starts at one page, and a page of before it did not fail
            setAsked({ list: pages.collection, pages: 0 })
            reloadCrashed(lines, pages.collection).catch(error =>
                log.error('books.register', error)
            )
        },
    }
}

export type RegisterLineRecord = ReturnType<typeof useRegisterLines>['rows'][number]
