import { AccessSection } from '../../../components/access/AccessSection'
import { BookPage } from '../../../components/book/BookPage'

export { AppErrorBoundary as ErrorBoundary } from '@tinycld/core/client/components/AppErrorBoundary'

export default function BookAccessScreen() {
    return (
        <BookPage title="Access">
            <AccessSection />
        </BookPage>
    )
}
