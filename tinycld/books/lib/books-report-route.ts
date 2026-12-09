// Books draws core's report view on its own routes, so a person who reads a Books report
// stays in Books, with the Books sidebar. Core's view takes the base route and builds its
// drill, Back and Save as links under it.

// The book-relative base route of core's report view; core gets it inside the book
// (`basePath`, bookPath). Back with no history opens it, so Books owns this route too: the
// Books reports screen (screens/[bookSlug]/reports/index.tsx).
export const BOOKS_REPORT_BASE = 'reports'

// One report: `bookHref(BOOKS_REPORT_ROUTE, { report: id })`. The param is not named like a
// record id: a report row is shared by all books (lib/switch-target.ts).
export const BOOKS_REPORT_ROUTE = 'reports/[report]'

// The book-relative route of core's report builder for a new report: `?source=` names the
// source.
export const BOOKS_NEW_REPORT_ROUTE = 'reports/new'

// A report's source key starts with its package's slug and a dot.
export const BOOKS_SOURCE_PREFIX = 'books.'

// `report`: draw core's report view. `foreign`: the report belongs to another package.
export type BooksReportState = 'report' | 'foreign'

// What the Books report route draws for the `reports` row of its id. Only a row that is
// loaded and names another package's source is foreign. No row (still loading, a failed
// read, no access, a deleted report) is `report`: core's view has its own frames for those,
// and the route must never take the view away while a person edits the report in it.
export function booksReportState(row: { source: string } | undefined): BooksReportState {
    if (row && !row.source.startsWith(BOOKS_SOURCE_PREFIX)) return 'foreign'
    return 'report'
}
