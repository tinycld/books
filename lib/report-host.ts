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
    // With no book, the slug is left out: Books then opens one
    const base = () => {
        const { lastSlug } = read()
        return lastSlug ? `books/${lastSlug}/reports` : 'books/reports'
    }
    return {
        routes: {
            report: id => `${base()}/${id}`,
            newReport: source => `${base()}/new?source=${source}`,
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
