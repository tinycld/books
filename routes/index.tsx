import { DocumentTitle } from '@tinycld/core/client/components/DocumentTitle'
import { LoadingState } from '@tinycld/core/client/components/LoadingState'
import { useLandingRedirect } from '@tinycld/core/client/lib/landing-redirect'
import { BooksLoadError, NoBooks } from '../components/book/BookFrames'
import { useBooks } from '../hooks/use-books'
import { bookHref, booksHome } from '../lib/book-href'
import { landingBook } from '../lib/book-landing'
import { useBookStore } from '../stores/book-store'

export { AppErrorBoundary as ErrorBoundary } from '@tinycld/core/client/components/AppErrorBoundary'

export default function BooksStart() {
    const { books, isReady, isError, retry } = useBooks()
    const last = useBookStore(s => s.lastSlug)
    const book = isReady ? landingBook(books, last) : null
    useLandingRedirect(booksHome(), book ? bookHref(book.slug, 'dashboard') : null)
    const isEmpty = isReady && books.length === 0
    return (
        <>
            <DocumentTitle pkg="Books" />
            <StartState isError={isError} isEmpty={isEmpty} onRetry={retry} />
        </>
    )
}

function StartState({
    isError,
    isEmpty,
    onRetry,
}: {
    isError: boolean
    isEmpty: boolean
    onRetry: () => void
}) {
    if (isError) return <BooksLoadError onRetry={onRetry} />
    if (isEmpty) return <NoBooks />
    return <LoadingState />
}
