// Where the back link of an entry leads: to the screen before, else to the list, or to the register that `from` names
import { useNavigateBack } from '@tinycld/core/client/lib/use-navigate-back'
import { useParams } from 'one'
import { useBookHref } from './use-book'

export function useEntryBack() {
    const href = useBookHref()
    const { from } = useParams<{ from?: string }>()
    const go = useNavigateBack(() => href(from ? `accounts/${from}` : 'entries'))
    return { label: from ? 'Register' : 'Journal entries', go }
}
