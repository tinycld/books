import { LoadingState } from '@tinycld/core/client/components/LoadingState'
import { ReportScreen } from '@tinycld/core/client/reports/screens/ReportScreen'
import { useParams } from 'one'
import { useReportBasePath } from '../../../hooks/use-report-base-path'

export { AppErrorBoundary as ErrorBoundary } from '@tinycld/core/client/components/AppErrorBoundary'

// The param is `report`, not `id`: a report is of no book
export default function BookReport() {
    const { report = '' } = useParams<{ report: string }>()
    const basePath = useReportBasePath()
    if (basePath === null) return <LoadingState />
    return <ReportScreen id={report} basePath={basePath} />
}
