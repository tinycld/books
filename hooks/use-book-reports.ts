import { usePackage } from '@ferrobase/client/react'
import { and, gte, lt } from '@tanstack/db'
import { useLiveQuery } from '@tanstack/react-db'
import { log } from '@tinycld/core/client/lib/logger'
import { useReportCatalog } from '@tinycld/core/client/reports/hooks/use-report-catalog'
import coreSchema from '@tinycld/core/schema'
import { reloadCrashed } from '../lib/reload-crashed'
import { groupReports } from '../shared/report-groups'

/** The reports of the sources of books that the user can open, in the groups of the list. */
export function useBookReports() {
    const reports = usePackage('core').collection(coreSchema.reports)
    // After a first start, the server makes the shipped reports at the first read of the reports on its routes, and a
    // live query is none. The catalog is such a read
    const catalog = useReportCatalog()
    // A guest with no access to the package gets no source, so there is nothing to make a report from. Until the
    // catalog is here, and when it fails, the choice stays: the dialog shows the load and its error
    const canCreate =
        !catalog.isReady || catalog.sources.some(source => source.key.startsWith('books.'))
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
    return {
        groups: groupReports(data ?? []),
        canCreate,
        isReady,
        isError: isLoadingError || isCrashed,
        retry: () => {
            reloadCrashed(reports, collection).catch(error => log.error('books.reports', error))
        },
    }
}

export type ReportGroup = ReturnType<typeof useBookReports>['groups'][number]
