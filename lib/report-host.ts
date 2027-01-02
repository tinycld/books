import type { ReportHostContribution } from '@tinycld/core/client/reports/lib/report-hosts'

export interface HostBooks {
    /** The book that was shown last */
    lastSlug: string | null
    /** The book of the report screen that has the focus */
    reportBook: { id: string; slug: string } | null
}

/**
 * What core needs to draw the reports of books on the routes of a book. A function of it is called at each use, and
 * `read` gives the books of that moment.
 */
export function reportHostOf(read: () => HostBooks): ReportHostContribution {
    return {
        // With no book: Books opens one that the person can read. The book that was shown last may be gone for them
        routes: {
            report: id => `books/reports/${id}`,
            newReport: source => `books/reports/new?source=${source}`,
        },
        // A source gives no row with no book
        query: (): Record<string, string> => {
            const { reportBook } = read()
            return reportBook ? { book: reportBook.id } : {}
        },
        openTarget: path => {
            const slug = read().reportBook?.slug ?? read().lastSlug
            return slug ? path.replace(/^books\//, `books/${slug}/`) : path
        },
    }
}
