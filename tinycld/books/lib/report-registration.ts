import { registerReportQuery, registerReportRoutes } from '@tinycld/core/reports/lib/report-hosts'
import { useBookStore } from '../stores/book-store'
import { slugLessPath } from './book-routes'
import { BOOKS_SOURCE_PREFIX } from './books-report-route'

// The server reads a Books source only inside the book the request names, so every report
// call on one carries the current book. The getter reads the store once per render of
// core's report view, not through a subscription. That is correct only because a book
// switch remounts the whole Books stack (the stack's `key` is the book id): every report
// view of the old book is gone before the store names the new one.
function currentBookQuery(): Record<string, string> {
    const id = useBookStore.getState().current?.id
    return id ? { book: id } : {}
}

// Books reports live only in Books: core's hub lists none of them, and a core report URL
// of one moves here. The routes are slug-less, so the legacy route puts the current book in.
const BOOKS_REPORT_ROUTES = {
    report: (id: string) => slugLessPath(`reports/${id}`),
    newReport: (key: string) => slugLessPath(`reports/new?source=${encodeURIComponent(key)}`),
}

export function registerBooksReports(): () => void {
    const undoQuery = registerReportQuery(BOOKS_SOURCE_PREFIX, currentBookQuery)
    const undoRoutes = registerReportRoutes(BOOKS_SOURCE_PREFIX, BOOKS_REPORT_ROUTES)
    return () => {
        undoQuery()
        undoRoutes()
    }
}
