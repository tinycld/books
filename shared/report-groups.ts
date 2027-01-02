// The groups of the list of the reports, and the place of each report in them

const GROUPS = [
    { key: 'overview', title: 'Overview' },
    { key: 'accounting', title: 'Accounting' },
    { key: 'saved', title: 'Saved' },
] as const

export type ReportGroupKey = (typeof GROUPS)[number]['key']

const OVERVIEW: ReadonlySet<string> = new Set([
    'books.balance_sheet',
    'books.profit_and_loss',
    'books.profit_and_loss_by_month',
])

export const isOfBooks = (source: string) => source.startsWith('books.')

/** `shippedKey` is empty for a report that a person saved. */
export function reportGroup(shippedKey: string | null): ReportGroupKey {
    if (!shippedKey) return 'saved'
    return OVERVIEW.has(shippedKey) ? 'overview' : 'accounting'
}

interface ListedReport {
    title: string
    shipped_key: string | null
}

/** The groups with a report, each with its reports by title. */
export function groupReports<T extends ListedReport>(reports: readonly T[]) {
    const sorted = [...reports].sort((a, b) => a.title.localeCompare(b.title))
    return GROUPS.map(group => ({
        ...group,
        reports: sorted.filter(report => reportGroup(report.shipped_key) === group.key),
    })).filter(group => group.reports.length > 0)
}
