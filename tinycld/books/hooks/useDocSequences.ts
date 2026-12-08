import { useLiveQuery } from '@tanstack/react-db'
import { log } from '@tinycld/core/lib/logger'
import { useStore } from '@tinycld/core/lib/pocketbase'
import { recoverLiveQueries } from '@tinycld/core/lib/recover-live-queries'
import { bookKey, inBook } from '../lib/book-query'
import { useBookId } from './useBook'

export function useDocSequences() {
    const bookId = useBookId()
    const [sequencesCollection] = useStore('books_doc_sequences')
    const sequencesQuery = useLiveQuery({
        query: query =>
            query
                .from({ sequence: sequencesCollection })
                .where(({ sequence }) => inBook(sequence.book, bookId))
                .orderBy(({ sequence }) => sequence.doc_type, 'asc'),
        queryKey: bookKey(bookId, 'books', 'doc-sequences'),
    })

    const retryLoad = () => {
        void recoverLiveQueries({
            queries: [sequencesQuery.collection],
            sources: [sequencesCollection],
            onError: error => log.error('books.sequences', error),
        })
    }

    // What a screen with other failed reads merges into its one recovery call.
    const recovery = sequencesQuery.isError
        ? { queries: [sequencesQuery.collection], sources: [sequencesCollection] }
        : { queries: [], sources: [] }

    return {
        sequences: sequencesQuery.data,
        isReady: sequencesQuery.isReady,
        hasLoadError: sequencesQuery.isError,
        retryLoad,
        recovery,
    }
}
