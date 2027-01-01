import { LoadingState } from '@tinycld/core/client/components/LoadingState'
import { useLandingRedirect } from '@tinycld/core/client/lib/landing-redirect'
import { useBook, useBookHref } from '../../hooks/use-book'
import { booksHome } from '../../lib/book-href'

export { AppErrorBoundary as ErrorBoundary } from '@tinycld/core/client/components/AppErrorBoundary'

export default function BookStart() {
    const { slug } = useBook()
    const href = useBookHref()
    useLandingRedirect(`${booksHome()}/${slug}`, href('dashboard'))
    return <LoadingState />
}
