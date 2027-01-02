import { usePackage } from '@ferrobase/client/react'
import { and, gte, lt } from '@tanstack/db'
import { useLiveQuery } from '@tanstack/react-db'
import { log } from '@tinycld/core/client/lib/logger'
import { useReportCatalog } from '@tinycld/core/client/reports/hooks/use-report-catalog'
import coreSchema from '@tinycld/core/schema'
import { reloadCrashed } from '../lib/reload-crashed'
import { groupReports, isOfBooks } from '../shared/report-groups'

/** The reports of the sources of books that the user can open, in the groups of the list. */
export function useBookReports() {
    const reports = usePackage('core').collection(coreSchema.reports)
    // After a first start, the server makes the shipped reports at the first read of the reports on its routes, and a
    // live query is none. The catalog is such a read
    const catalog = useReportCatalog()
    const { data, isReady, isLoadingError, isCrashed, collection } = useLiveQuery({
        queryKey: ['books-reports'],
        query: q =>
            q
                .from({ report: reports })
                // A source is `<package>.<name>`, and `/` is the character after `.`
                .where(({ report }) =>
                    and(gte(report.source, 'books.'), lt(report.source, 'books/'))
                ),
    })
    const isListError = isLoadingError || isCrashed
    const isError = isListError || catalog.isError
    return {
        groups: groupReports(data ?? []),
        // A guest with no access to the package gets no source, so there is nothing to make a report from
        canCreate: catalog.sources.some(source => isOfBooks(source.key)),
        // The two are apart: the reports show when the list is here, also when the sources fail
        isListReady: isReady && !isListError,
        isReady: isReady && catalog.isReady && !isError,
        isError,
        retry: () => {
            if (catalog.isError) catalog.retry()
            if (isListError)
                reloadCrashed(reports, collection).catch(error => log.error('books.reports', error))
        },
    }
}

export type ReportGroup = ReturnType<typeof useBookReports>['groups'][number]
