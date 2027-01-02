import { LoadingState } from '@tinycld/core/client/components/LoadingState'
import { NewReportScreen } from '@tinycld/core/client/reports/screens/NewReportScreen'
import { useReportBasePath } from '../../../hooks/use-report-base-path'

export { AppErrorBoundary as ErrorBoundary } from '@tinycld/core/client/components/AppErrorBoundary'

export default function BookNewReport() {
    const basePath = useReportBasePath()
    if (basePath === null) return <LoadingState />
    return <NewReportScreen basePath={basePath} />
}
