import { LoadingState } from '@tinycld/core/client/components/LoadingState'
import { useParams } from 'one'
import { BookMissing } from '../../components/book/BookFrames'
import { isUsableSlug } from '../../shared/book-slug'

export { AppErrorBoundary as ErrorBoundary } from '@tinycld/core/client/components/AppErrorBoundary'

export default function Rest() {
    const { bookSlug = '' } = useParams<{ bookSlug: string }>()
    // A link with no slug comes here while the layout sends it on
    if (!isUsableSlug(bookSlug)) return <LoadingState />
    return <BookMissing />
}
