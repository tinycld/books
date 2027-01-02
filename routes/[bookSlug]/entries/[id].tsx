import { useParams } from 'one'
import { EntryScreen } from '../../../components/entries/EntryScreen'

export { AppErrorBoundary as ErrorBoundary } from '@tinycld/core/client/components/AppErrorBoundary'

export default function EntryRoute() {
    const { id = '' } = useParams<{ id: string }>()
    // Another entry is another screen, with its own form
    return <EntryScreen key={id} entryId={id} />
}
