import { BookPage } from '../../../components/book/BookPage'
import { BooksSection } from '../../../components/book/BooksSection'

export { AppErrorBoundary as ErrorBoundary } from '@tinycld/core/client/components/AppErrorBoundary'

export default function BookListScreen() {
    return (
        <BookPage title="Books">
            <BooksSection />
        </BookPage>
    )
}
