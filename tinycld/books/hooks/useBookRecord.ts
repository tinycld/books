import { and, type Collection, eq, type UtilsRecord } from '@tanstack/db'
import { useLiveQuery } from '@tanstack/react-db'
import { bookKey, inBook } from '../lib/book-query'
import { useBookId } from './useBook'

/**
 * One record of a per-book collection by id, live, only when it is in the current book:
 * core's useRecord with the book term. An id of another book's record (a URL, a start
 * param, a stale relation) reads as no record, so the screen shows its not-found state.
 * Disabled (no query, `record` undefined, not loading) while `id` is empty.
 */
export function useBookRecord<
    TRow extends { id: string; book: string },
    TUtils extends UtilsRecord,
    TInsert extends object,
>(
    collection: Collection<TRow, string | number, TUtils, never, TInsert>,
    id: string | null | undefined
): { record: TRow | undefined; isLoading: boolean } {
    const bookId = useBookId()
    const { data, isLoading } = useLiveQuery({
        queryKey: bookKey(bookId, 'record', collection.id, id ?? ''),
        query: q =>
            id
                ? q
                      .from({ r: collection })
                      .where(({ r }) => and(eq(r.id, id), inBook(r.book, bookId)))
                      .findOne()
                : null,
    })
    return { record: id ? data : undefined, isLoading: id ? isLoading : false }
}
