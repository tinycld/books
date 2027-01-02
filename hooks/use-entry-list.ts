// The entries of the list, newest first, in pages. The server filters them. With a search text it searches them
import { ferrobaseSearch } from '@ferrobase/client'
import { usePackage } from '@ferrobase/client/react'
import { and, eq, type FilterExpr, gte, lte } from '@ferrobase/client/schema'
import { gte as from, eq as is, lte as to } from '@tanstack/db'
import {
    BasicIndex,
    createCollection,
    materialize,
    toArray,
    useLiveInfiniteQuery,
} from '@tanstack/react-db'
import { useDb } from '@tinycld/core/client/lib/data-context'
import { log } from '@tinycld/core/client/lib/logger'
import { useDebouncedValue } from '@tinycld/core/client/lib/use-debounced-value'
import { useMemo, useState } from 'react'
import { reloadCrashed } from '../lib/reload-crashed'
import schema from '../schema'
import { type ListFilters, searchOf } from '../shared/entry-list'
import { localDay, rangeForPreset } from '../shared/register'
import { useBook } from './use-book'

export const ENTRY_PAGE_SIZE = 100
/** The most results of a search that the list shows */
export const MOST_FOUND = 200
const DEBOUNCE_MS = 200
// A connection has 8 live searches, and each text that a person types is one: an old one ends soon
const SEARCH_GC_MS = 100

export function useEntryList(filters: ListFilters, startMonth: number) {
    const book = useBook()
    const db = useDb()
    if (db === null) throw new Error('The list of entries needs a DataProvider above it')
    const entries = usePackage('books').collection(schema.journal_entries)
    const typed = searchOf(filters.search)
    const debounced = useDebouncedValue(filters.search, DEBOUNCE_MS)
    const searched = typed === null ? null : searchOf(debounced)
    const text = searched ?? ''
    // A text of signs alone has no word, so it finds nothing, and the server is not asked
    const hasNoWord = searched === ''
    const range =
        filters.range === 'all-dates'
            ? null
            : rangeForPreset(filters.range, localDay(new Date()), startMonth)
    const first = range?.from ?? ''
    const last = range?.to ?? ''
    const { status } = filters

    const source = useMemo(() => {
        if (text === '') return entries
        const collection = createCollection({
            ...ferrobaseSearch({
                connection: db.connection,
                package: 'books',
                collection: schema.journal_entries,
                text,
                // The last word also finds the start of a word
                prefix: true,
                where: row => {
                    const all: FilterExpr[] = [eq(row.book, book.id)]
                    if (status !== 'all') all.push(eq(row.status, status))
                    if (first !== '') all.push(gte(row.date, first), lte(row.date, last))
                    return and(...all)
                },
                orderBy: [
                    { field: 'date', direction: 'desc' },
                    { field: 'id', direction: 'desc' },
                ],
                // One more, to know if there are more than the list shows
                limit: MOST_FOUND + 1,
            }),
            gcTime: SEARCH_GC_MS,
            autoIndex: 'eager',
            defaultIndexType: BasicIndex<string>,
        })
        // It has the rows of the collection, and the list only reads them
        return collection as unknown as typeof entries
    }, [db, entries, book.id, text, status, first, last])

    const pages = useLiveInfiniteQuery(
        q => {
            let query = q.from({ entry: source }).where(({ entry }) => is(entry.book, book.id))
            if (status !== 'all') query = query.where(({ entry }) => is(entry.status, status))
            if (first !== '') {
                query = query
                    .where(({ entry }) => from(entry.date, first))
                    .where(({ entry }) => to(entry.date, last))
            }
            return (
                query
                    // Each entry has a day. With nulls first, a page could read the whole collection
                    .orderBy(({ entry }) => entry.date, { direction: 'desc', nulls: 'last' })
                    .orderBy(({ entry }) => entry.id, 'desc')
                    .select(({ entry }) => ({
                        ...entry,
                        original: materialize(
                            q
                                .from({ original: entries })
                                .where(({ original }) => is(original.id, entry.reverses))
                                .findOne()
                        ),
                        reversals: toArray(
                            q
                                .from({ reversal: entries })
                                .where(({ reversal }) => is(reversal.reverses, entry.id))
                        ),
                    }))
            )
        },
        {
            queryKey: ['books-entries', source.id, book.id, status, first, last],
            // The server sends all results of a search at the start, so a search is one page
            pageSize: text === '' ? ENTRY_PAGE_SIZE : MOST_FOUND,
        }
    )

    // A page that fails gives no error: the list only stays as long as it was
    const [asked, setAsked] = useState<{ list: unknown; from: number }>({ list: null, from: 0 })
    // Only when the ask added no page. A list that got shorter since then is no failure
    const isNextFailed =
        asked.list === pages.collection &&
        pages.hasNextPage &&
        asked.from === pages.pages.length &&
        !pages.isFetchingNextPage

    // While the search for a new text is on its way, the rows of the text before stay
    const scope = JSON.stringify([book.id, status, first, last])
    const answer = text !== '' && pages.isReady ? pages.data : undefined
    const [kept, setKept] = useState<{ scope: string; rows: typeof pages.data } | null>(null)
    if (typed === null && kept !== null) setKept(null)
    else if (answer !== undefined && kept?.rows !== answer) setKept({ scope, rows: answer })
    const shown = text !== '' && !pages.isReady && kept?.scope === scope ? kept.rows : pages.data

    return {
        rows: hasNoWord ? [] : shown,
        isReady: !pages.isLoading && filters.search === debounced,
        // Until the server answers the typed text, the rows that show are not those of the text
        isSearching: typed !== null && (filters.search !== debounced || !pages.isReady),
        isError: pages.isLoadingError || pages.isCrashed,
        isCut: text !== '' && source.size > MOST_FOUND,
        hasMore: searched === null && pages.hasNextPage,
        isLoadingMore: pages.isFetchingNextPage,
        isNextFailed,
        loadMore: () => {
            setAsked({ list: pages.collection, from: pages.pages.length })
            void pages.fetchNextPage()
        },
        retry: () => {
            reloadCrashed(source, pages.collection).catch(error =>
                log.error('books.entries', error)
            )
        },
    }
}

export type EntryListRow = ReturnType<typeof useEntryList>['rows'][number]
