import { useParams } from 'one'
import { NewEntryScreen } from '../../../components/entries/NewEntryScreen'

export { AppErrorBoundary as ErrorBoundary } from '@tinycld/core/client/components/AppErrorBoundary'

export default function NewEntryRoute() {
    const { replacesId } = useParams<{ replacesId?: string }>()
    return <NewEntryScreen replaces={replacesId} />
}
