import { NewReportScreen } from '@tinycld/core/reports/screens/NewReportScreen'
import { useBook } from '../../../hooks/useBook'
import { bookPath } from '../../../lib/book-routes'
import { BOOKS_REPORT_BASE } from '../../../lib/books-report-route'

/**
 * Core's report builder for a new Books report (`?source=` names the source), on a Books
 * route: the Books sidebar stays, the preview runs in this book, and Back and Save open
 * the book's reports.
 */
export default function BooksNewReportRoute() {
    const { slug } = useBook()
    return <NewReportScreen basePath={bookPath(slug, BOOKS_REPORT_BASE)} />
}
